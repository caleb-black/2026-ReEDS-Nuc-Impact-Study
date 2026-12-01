"""
Start a ReEDS run from a saved solve year of a finished run (the "trunk").

The trunk must keep its restart files (keep_g00_files=1). The branch is a copy of the
trunk folder that solves only the years from --year to the end, starting from the
trunk's restart file for the last iteration of the solve year before --year.

Examples (run from the repo root, in the reeds conda env):
    python branch_from_trunk.py runs/BRV_0p5G_val BRV_same --year 2044
    python branch_from_trunk.py runs/BRV_0p5G_val BRV_1G --year 2044 --mw 1000
    python branch_from_trunk.py runs/BRV_0p5G_val BRV_it1 --year 2044 --switch GSw_PRM_StressIterateMax=1
Then:
    runs\\<branch>\\call_<branch>.bat

What can change in a branch:
* --mw     : the prescribed capacity of --tech that comes online in --year in --region.
             Prescriptions are compiled into the restart file, so the branch gets a small
             GAMS patch (inputs_case/branch_patch.gms) that its copy of
             reeds/core/solve/3_solve_oneyear.gms includes on every solve. The patch
             rebuilds the five prescription symbols with the formulas of b_inputs.gms:
             prescribednonrsc, m_required_prescriptions, prescribed_build,
             prescription_check and force_prescribe. These are the only symbols that differ
             between the compiled 0 GW and 0.5 GW Emery models (checked with gdxdiff).
             inputs_case/unitdata.csv is also edited because PRAS reads unit sizes from it.
* --switch : a value in inputs_case/switches.csv. This only has an effect for switches
             that Python reads during the run (resource adequacy, PRAS, stress periods,
             keep_g00_files). GAMS switches are compiled into the restart file.
"""
import argparse
import csv
import glob
import io
import json
import os
import re
import shutil
import sys

import pandas as pd

SOLVE_GMS = os.path.join('reeds', 'core', 'solve', '3_solve_oneyear.gms')
HOOK_ANCHOR = 'tmodel("%cur_year%") = yes ;'
HOOK = '$if exist inputs_case%ds%branch_patch.gms $include inputs_case%ds%branch_patch.gms'
## Folders under outputs/ that only hold files written while solving (keep years < --year)
OUTPUT_SOLVE_DIRS = ['outputs/tc_phaseout_data', 'outputs/figures/resource_adequacy']


def file_year(name):
    """Return the 4-digit model year in a file or folder name (or None)."""
    m = re.search(r'(?<!\d)(20\d\d)(?!\d)', name)
    return int(m.group(1)) if m else None


def make_ignore(trunk, year):
    """Leave out what the branch will write again (files of year >= `year`, reports)."""
    def ignore(folder, names):
        rel = os.path.relpath(folder, trunk).replace('\\', '/')
        is_file = {n: os.path.isfile(os.path.join(folder, n)) for n in names}
        late = {n: (file_year(n) or 0) >= year for n in names}
        if rel == '.':
            ## Launcher and debug dumps of late years
            return [
                n for n in names
                if (is_file[n] and n.startswith('call_'))
                or (is_file[n] and n.startswith('alldata_') and late[n])
            ]
        if rel == 'g00files':
            return names
        if rel == 'lstfiles':
            return [n for n in names if is_file[n] and (late[n] or n.startswith('report_'))]
        if rel == 'handoff' or rel.startswith('handoff/'):
            return [n for n in names if late[n]]
        if rel == 'inputs_case':
            ## Stress periods that PRAS added while solving years >= `year` (iteration 1 and
            ## later). The stress{t}i0 seed folders are written by input processing for every
            ## solve year, so they are inputs of the branch and stay.
            return [
                n for n in names
                if re.fullmatch(r'stress\d{4}i[1-9]\d*', n) and late[n]
            ]
        if rel == 'outputs':
            ## Keep per-year RA files of early years and non-csv setup files;
            ## drop the report products (outputs.h5, *.gdx, csvs) and report folders.
            out = []
            for n in names:
                if not is_file[n]:
                    if n not in ('tc_phaseout_data', 'figures'):
                        out.append(n)
                elif late[n]:
                    out.append(n)
                elif n == 'outputs.h5' or n.endswith('.gdx'):
                    out.append(n)
                elif n.endswith('.csv') and file_year(n) is None:
                    out.append(n)
            return out
        if rel == 'outputs/figures':
            return [n for n in names if n != 'resource_adequacy']
        if rel in OUTPUT_SOLVE_DIRS:
            return [n for n in names if late[n]]
        return []
    return ignore


def read_csv_lines(fpath):
    """Return (header line, data lines, newline) of a text csv, keeping the exact bytes."""
    with open(fpath, newline='') as f:
        text = f.read()
    newline = '\r\n' if '\r\n' in text else '\n'
    lines = text.split(newline)
    if lines and lines[-1] == '':
        lines = lines[:-1]
    return lines[0], lines[1:], newline


def write_csv_lines(fpath, header, lines, newline):
    with open(fpath, 'w', newline='') as f:
        f.write(newline.join([header] + lines) + newline)


def parse_line(line):
    return next(csv.reader(io.StringIO(line)))


def get_vintage(inputs_case, tech, year):
    """Vintage of new capacity of `tech` built in `year` (as in writecapdat.py)."""
    ivt = pd.read_csv(os.path.join(inputs_case, 'ivt.csv'), index_col=0)
    ivt.index = ivt.index.str.lower()
    return f'new{ivt.loc[tech.lower(), str(year)]}'


def set_prescription(branch, year, prev, tech, region, mw):
    """Change the prescribed capacity in the input files and write the GAMS patch."""
    inputs_case = os.path.join(branch, 'inputs_case')
    sw = pd.read_csv(
        os.path.join(inputs_case, 'switches.csv'), header=None, index_col=0).squeeze(1)
    if int(sw.get('GSw_WaterMain', 0)):
        sys.exit('GSw_WaterMain=1 is not supported (the prescription has cooling-tech names)')

    ### prescribed_nonRSC.csv: *i,v,r,t,value (record of the input; GAMS does not read it again)
    fpath = os.path.join(inputs_case, 'prescribed_nonRSC.csv')
    header, lines, nl = read_csv_lines(fpath)
    rows = [parse_line(line) for line in lines]
    window = [
        k for k, row in enumerate(rows)
        if (row[0].lower() == tech) and (prev < int(row[3]) <= year)
        and (region is None or row[2] == region)
    ]
    if region is None:
        regions = sorted(set(rows[k][2] for k in window))
        if len(regions) != 1:
            sys.exit(f'Found {len(regions)} regions with {tech} in ({prev},{year}]; give --region')
        region = regions[0]
    if any(int(rows[k][3]) != year for k in window):
        sys.exit(f'{tech} in {region} has prescriptions between {prev} and {year}; not supported')
    if len(window) > 1:
        sys.exit(f'More than one {tech} prescription in {region} for {year}; not supported')
    ### Demonstration plants are added to the same records
    if int(sw.get('GSw_NuclearDemo', 0)) and os.path.isfile(
        os.path.join(inputs_case, 'demonstration_plants.csv')
    ):
        demo = pd.read_csv(os.path.join(inputs_case, 'demonstration_plants.csv'))
        if ((demo.i.str.lower() == tech) & (demo.r == region)
                & (demo.t > prev) & (demo.t <= year)).any():
            sys.exit(f'A demonstration plant of {tech} is in {region} in ({prev},{year}]; not supported')
    vintage = rows[window[0]][1] if window else get_vintage(inputs_case, tech, year)
    old = float(rows[window[0]][4]) if window else 0.
    if mw == 0:
        lines = [line for k, line in enumerate(lines) if k not in window]
    elif window:
        rows[window[0]][4] = f'{float(mw)}'
        lines[window[0]] = ','.join(rows[window[0]])
    else:
        lines.append(f'{tech},{vintage},{region},{year},{float(mw)}')
    write_csv_lines(fpath, header, lines, nl)

    ### unitdata.csv: PRAS reads the unit sizes from it during the stress iterations.
    ### Edit the one line in place so the rest of the file keeps its exact bytes.
    fpath = os.path.join(inputs_case, 'unitdata.csv')
    header, lines, nl = read_csv_lines(fpath)
    cols = parse_line(header)
    ci = {c: cols.index(c) for c in ['tech', 'r', 'StartYear', 'summer_power_capacity_MW']}
    matches = []
    for k, line in enumerate(lines):
        if f',{tech},' not in f',{line.lower()},':
            continue
        row = parse_line(line)
        if (
            (row[ci['tech']].lower() == tech) and (row[ci['r']] == region)
            and (prev < float(row[ci['StartYear']]) <= year)
        ):
            matches.append(k)
    unit_old = (
        float(parse_line(lines[matches[0]])[ci['summer_power_capacity_MW']]) if len(matches) == 1
        else None)
    if len(matches) > 1:
        sys.exit(f'{len(matches)} {tech} units start in {region} in ({prev},{year}]; not supported')
    if (unit_old or 0) != old:
        sys.exit(f'unitdata.csv has {unit_old} MW but prescribed_nonRSC.csv has {old} MW')
    if (mw > 0) and (not matches):
        sys.exit(
            f'The trunk has no {tech} unit in {region} in {year}, so PRAS has no unit row to '
            'resize. Use a trunk that has this prescription (nonzero MW).')
    if matches:
        if mw == 0:
            del lines[matches[0]]
        else:
            row = parse_line(lines[matches[0]])
            row[ci['summer_power_capacity_MW']] = f'{float(mw)}'
            buf = io.StringIO()
            csv.writer(buf, lineterminator='').writerow(row)
            lines[matches[0]] = buf.getvalue()
        write_csv_lines(fpath, header, lines, nl)

    ### GAMS patch. It is included on each solve, so it must give the same result each time:
    ### it rebuilds the symbols from prescribednonrsc with the formulas of b_inputs.gms.
    idx = f'"{tech}","{vintage}","{region}"'
    patch = f'''\
* Written by branch_from_trunk.py; included by 3_solve_oneyear.gms on each solve.
* Sets the prescribed {tech} ({vintage}) capacity that comes online in {region} in {year}
* to {mw:g} MW (trunk: {old:g} MW). Formulas as in reeds/core/setup/b_inputs.gms.
prescribednonrsc({idx},"{year}") = {mw:g} ;
m_required_prescriptions({idx},t)$tmodel_new(t)
    = sum{{tt$[yeart(t)>=yeart(tt)], prescribednonrsc({idx},tt) }} ;
prescribed_build({idx},t)$tmodel_new(t)
    = sum{{tt$[(yeart(tt)<=yeart(t))
              $(yeart(tt)>sum{{ttt$tprev(t,ttt), yeart(ttt) }})],
          prescribednonrsc({idx},tt) + prescribedrsc({idx},tt) }} ;
prescription_check({idx},t) = no ;
prescription_check({idx},t)$[prescribed_build({idx},t)
    $ivt("{tech}","{vintage}",t)$tmodel_new(t)$(not ban("{tech}"))] = yes ;
force_prescribe({idx},t) = no ;
force_prescribe({idx},t)$[(yeart(t) < firstyear("{tech}"))$newv("{vintage}")] = yes ;
force_prescribe({idx},t)$[prescribed_build({idx},t)] = yes ;
abort$[({mw:g} > 0)$(not valinv({idx},"{year}"))]
    "branch_patch: {tech} {vintage} cannot be built in {region} in {year} in this restart file" ;
'''
    with open(os.path.join(inputs_case, 'branch_patch.gms'), 'w') as f:
        f.write(patch)

    ### Hook in the branch copy of 3_solve_oneyear.gms (the repo file is not changed)
    fpath = os.path.join(branch, SOLVE_GMS)
    with open(fpath, newline='') as f:
        code = f.read()
    if HOOK not in code:
        if code.count(HOOK_ANCHOR) != 1:
            sys.exit(f'Found {code.count(HOOK_ANCHOR)} hook anchors in {SOLVE_GMS}; expected 1')
        nl = '\r\n' if '\r\n' in code else '\n'
        code = code.replace(
            HOOK_ANCHOR, f'{HOOK_ANCHOR}{nl}{nl}* Branch patch (branch_from_trunk.py){nl}{HOOK}', 1)
        with open(fpath, 'w', newline='') as f:
            f.write(code)
    with open(fpath) as f:
        if HOOK not in f.read():
            sys.exit(f'Failed to write the hook into {fpath}')
    print(f'Prescription: {tech} {vintage} in {region}, {year}: {old:g} MW -> {mw:g} MW')
    return {'tech': tech, 'vintage': vintage, 'region': region, 'mw_trunk': old, 'mw': float(mw)}


def edit_switches(branch, items):
    """Change values in switches.csv, keeping the other lines as they are."""
    fpath = os.path.join(branch, 'inputs_case', 'switches.csv')
    header, lines, nl = read_csv_lines(fpath)
    lines = [header] + lines
    keys = [line.split(',', 1)[0] for line in lines]
    changes = {}
    for item in items:
        key, value = item.split('=', 1)
        if key not in keys:
            sys.exit(f'{key} is not in switches.csv')
        k = keys.index(key)
        old = lines[k].split(',', 1)[1]
        lines[k] = f'{key},{value}'
        changes[key] = [old, value]
        print(f'Switch: {key}: {old} -> {value}')
    write_csv_lines(fpath, lines[0], lines[1:], nl)
    return changes


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('trunk', help='path to the finished run folder (keep_g00_files=1)')
    parser.add_argument('name', help='name of the new run folder (made next to the trunk)')
    parser.add_argument('--year', '-y', type=int, required=True, help='first solve year of the branch')
    parser.add_argument('--mw', type=float, default=None, help='prescribed capacity in --year [MW]')
    parser.add_argument('--tech', default='nuclear', help='prescribed technology')
    parser.add_argument('--region', default=None, help='model region of the prescription (default: find it)')
    parser.add_argument('--switch', '-s', action='append', default=[], metavar='KEY=VALUE',
                        help='change a value in inputs_case/switches.csv (can be repeated)')
    args = parser.parse_args()

    trunk = os.path.abspath(args.trunk)
    trunk_name = os.path.basename(trunk)
    branch = os.path.join(os.path.dirname(trunk), args.name)
    if os.path.exists(branch):
        sys.exit(f'{branch} already exists')
    launchers = glob.glob(os.path.join(trunk, f'call_{trunk_name}.*'))
    if len(launchers) != 1:
        sys.exit(f'Expected one launcher call_{trunk_name}.bat/.sh in the trunk')
    ext = os.path.splitext(launchers[0])[1]

    ### Find the restart file: the last iteration of the solve year before --year
    years = pd.read_csv(
        os.path.join(trunk, 'inputs_case', 'modeledyears.csv')).columns.astype(int).tolist()
    if args.year not in years[1:]:
        sys.exit(f'--year must be one of {years[1:]}')
    prev = years[years.index(args.year) - 1]
    restarts = glob.glob(os.path.join(trunk, 'g00files', f'{trunk_name}_{prev}i*.g00'))
    if not restarts:
        sys.exit(f'No restart file for {prev} in the trunk. Run the trunk with keep_g00_files=1.')
    restart = max(restarts, key=lambda f: int(re.search(r'i(\d+)\.g00$', f).group(1)))
    if not os.path.isfile(os.path.join(trunk, 'handoff', 'reeds_data', f'ccdata_{prev}.gdx')):
        print(f'WARNING: handoff/reeds_data/ccdata_{prev}.gdx is missing in the trunk')

    ### Copy the trunk and the restart file
    print(f'Copying {trunk_name} -> {args.name} ...')
    shutil.copytree(trunk, branch, ignore=make_ignore(trunk, args.year))
    for folder in ['g00files', 'lstfiles']:
        os.makedirs(os.path.join(branch, folder), exist_ok=True)
    restart_new = os.path.basename(restart).replace(trunk_name, args.name)
    shutil.copy2(restart, os.path.join(branch, 'g00files', restart_new))

    ### Keep the timing rows of the years before the branch
    fpath = os.path.join(branch, 'meta.csv')
    if os.path.isfile(fpath):
        header, lines, nl = read_csv_lines(fpath)
        lines = [header] + lines
        start = lines.index('year,process,starttime,stoptime,processtime') + 1
        keep = start
        while keep < len(lines) and int(lines[keep].split(',')[0]) < args.year \
                and lines[keep].split(',')[1] not in ('report.gms', 'end'):
            keep += 1
        write_csv_lines(fpath, lines[0], lines[1:keep], nl)

    ### Changes
    info = {
        'trunk': trunk, 'branch': branch, 'year': args.year, 'prev': prev,
        'restart': os.path.basename(restart), 'prescription': None, 'switches': {},
    }
    if args.mw is not None:
        info['prescription'] = set_prescription(
            branch, args.year, prev, args.tech.lower(), args.region, args.mw)
    if args.switch:
        info['switches'] = edit_switches(branch, args.switch)
    with open(os.path.join(branch, 'branch_info.json'), 'w') as f:
        json.dump(info, f, indent=1)

    ### Launcher: the trunk launcher from the --year block to the end, with the new name
    with open(launchers[0]) as f:
        lines = f.readlines()
    marker = next((i for i, line in enumerate(lines) if line.strip() == f':: Year: {args.year}'
                   or line.strip() == f'# Year: {args.year}'), None)
    if marker is None:
        sys.exit(f'Could not find the block for {args.year} in {launchers[0]}')
    start = marker - 1 if lines[marker - 1].strip() in ('::', '#') else marker
    launcher = os.path.join(branch, f'call_{args.name}{ext}')
    with open(launcher, 'w') as f:
        f.write(f"echo 'Running {args.name} from {args.year} (trunk: {trunk_name})'\n")
        f.write((f'cd /d {branch}\n' if ext == '.bat' else f'cd {branch}\n'))
        f.writelines(line.replace(trunk_name, args.name) for line in lines[start:])
    if ext != '.bat':
        os.chmod(launcher, 0o755)
    for fname in [f'dump_alldata{ext}']:
        fpath = os.path.join(branch, fname)
        if os.path.isfile(fpath):
            with open(fpath) as f:
                text = f.read()
            with open(fpath, 'w') as f:
                f.write(text.replace(trunk_name, args.name))
    ### Keep the log of the years before the branch: reeds/log.py reads the solve times
    ### from gamslog.txt and would take the trunk's later entries for the branch's own
    fpath = os.path.join(branch, 'gamslog.txt')
    if os.path.isfile(fpath):
        with open(fpath, errors='replace') as f:
            text = f.read()
        cut = text.find(f'starting 1_tc_phaseout.py for {args.year}')
        if cut >= 0:
            text = text[:text.rfind('\n', 0, cut) + 1]
        with open(fpath, 'w') as f:
            f.write(text + f'\n***** Branch {args.name} from {trunk_name} at {args.year} '
                    f'(restart {os.path.basename(restart)}) *****\n\n')
    print(f'Restart file: {restart_new}\nLauncher: {launcher}')


if __name__ == '__main__':
    main()
