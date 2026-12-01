# 2026-ReEDS-Nuc-Impact-Study
Study undertaken initially by Caleb Black at the University of Utah in an effort to understand the economic impacts of nuclear deployments in WECC. Contains record of changes and details of study and points to the ReEDS repository used to perform some model runs.


The ReEDS version ran:
 reeds_commit: 0c0ea27500755f3e2513b93c6d97a74b95846021
 reeds_source_head: ba40ec23eeec4bccebc572890cc7a295a6cd5e25

Cases file is the 0.5 cases ran (see below for trunk definition). 
Branch from trunk file is the methodology for copying the run files from a trunk run (trunk being with the .g00 files kept) so that the change can be made at the year 2044 and reran from that point. 
The modified generator database is added to: \inputs\capacity_exogenous\ReEDS_generator_database_final_EIA-NEMS_0.5GNucUT.csv. 
Changes to the generator base are as follows: 
- Retirement year of Emery County coaloldscr (lines 6910-6915 and 9046-9047) was changed or checked to be 2044 (matches modeling year)
- Build year of Huntington plant was changed (lines 9046-9047) from 2011 to 2009. Since the model starts at 2010, there is slight change but should be very small impact. This was changed so the endogenous retirement timing was enforced.
- Line at the very end (line 26624) added nuclear buildout. 
