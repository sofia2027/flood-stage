# Flood Stage

**[Play it in your browser](https://sofia2027.github.io/flood-stage/)**

A game about a flood in the real Miami. You drive, sail and fly through a city with 794 km of real streets and 17,570
real buildings. On Friday evening, 10 October 2025, somebody opens the gates that keep the Everglades out, and the
streets beside the Miami River go under.

How high the water stands and how fast it runs is calculated from GloFAS river flow, read with the Python library
[riverpulse](https://github.com/sofia2027/riverpulse).

| Way in | What you get |
|---|---|
| Start the story | six chapters, from 8 to 12 October 2025 |
| Straight to the flood | five people on car roofs, a boat, and 500 seconds to reach them |
| Just explore | a car and the whole city |

## What is real and what is not

- **Real data for 2025:** streets, buildings, ground height, tide, rain and wind, and the flow of the river and the
  Everglades.
- **Calculated:** the height and speed of the flood, with the river's real width and dredged depth. What the water does
  to cars and people follows
  [tests at UNSW Sydney](https://www.unsw.edu.au/content/dam/pdfs/engineering/civil-environmental/water-research-laboratory/publications/WRL-TR2017-07-Vehicle-Stability-Testing-for-Flood-Flows.pdf)
  and the limits of
  [Australian Rainfall and Runoff](https://arr.ga.gov.au/__data/assets/pdf_file/0005/40487/ARR_Project_10_Stage1_report_Final.pdf).
- **Invented:** the story, its people and companies, and the open gates. In GloFAS, the Miami River never carried more
  than 38 m³/s in 2025, and that floods nothing.

This is a game and a prototype. It is not a flood warning and not safety training, and nobody who works in flood safety
has checked it yet. In a real flood, stay out of the water.

## What it needs

A browser with WebGL 2. The game was tested in Chrome and Edge on Windows. Phones were tried as phone-sized windows
with touch on a computer, and once as a real phone. Firefox, and Safari on a computer, have not been tried.

## Data and credits

| Source | Used for | Terms |
|---|---|---|
| [GloFAS v4 reanalysis](https://doi.org/10.24381/cds.a4fdd6b9), Copernicus Emergency Management Service | daily flow of the river and of the Everglades, 2025 | [CEMS-FLOODS licence](https://ewds.climate.copernicus.eu/licences/cems-floods) |
| [HydroRIVERS](https://www.hydrosheds.org), Lehner and Grill (2013) | the lines the flow runs along | free use, with citation and link |
| [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) | streets, buildings, water, parks, places | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) (Mapzen; U.S. Geological Survey, NOAA) | ground height | [attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| [NOAA GHCNh](https://www.ncei.noaa.gov/products/global-historical-climatology-network-hourly) (Menne et al., 2023), Miami International Airport | rain, cloud, wind, temperature | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [NOAA CO-OPS](https://tidesandcurrents.noaa.gov/stationhome.html?id=8723214), Virginia Key | hourly water level | public domain |

- Contains modified Copernicus Emergency Management Service information 2025.
- The weather is NOAA's, sorted into hours here, so it is no longer NOAA's original data. NOAA does not endorse the game.
- `data/world.json` is made from OpenStreetMap, © OpenStreetMap contributors, and is available under the Open Database
  Licence.
- The page loads [three.js](https://threejs.org) (MIT), [earcut](https://github.com/mapbox/earcut) (ISC) and the fonts
  Poppins and Source Serif 4 (SIL Open Font License) from their public servers.

## Rights

© 2026 Sofia Lazar. All rights reserved. The open data above keeps its own licences.

Play the game and share the link as you like. Please ask before you copy, change or reuse the code.
