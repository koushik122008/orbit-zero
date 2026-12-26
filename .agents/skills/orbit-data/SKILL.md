---
name: orbit-data
description: Rules for satellite, debris, launch and asteroid data in this project. Use for any data fetching, orbit math or alerts.
---
- Use CelesTrak GP data in JSON format, never TLE. Parse with satellite.js json2satrec.
- Cache all data. Refetch CelesTrak at most every 2 hours.
- Launches: Launch Library 2, cached. Asteroids: NASA NeoWs.
- Keep API keys out of frontend code.
- Label the user's launch and any staged collision as SIMULATED.
- Call close approaches "screening alerts", not confirmed collisions.
- Build one feature at a time and test it before the next.
