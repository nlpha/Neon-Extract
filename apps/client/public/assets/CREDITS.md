# Client 3D Asset Credits

All `.glb` models in `apps/client/public/assets/models/` are sourced from official **Kenney** 3D asset packs released under **Creative Commons Zero (CC0 1.0 Universal — Public Domain)** (`https://creativecommons.org/publicdomain/zero/1.0/`).

For web runtime unification, colormap-atlas models were split into self-contained semantic material primitives (`noir_body`, `noir_dark_steel`, `noir_alloy_trim`, `noir_tire`, `noir_glass`, `noir_amber_light`, `noir_crimson_light`) with external texture references removed, and all materials are remapped at runtime through `createCyberpunkWorldMaterial` with `NearestFilter` PBR maps and uniform `20 px/m` world-space UVs.

## Pack Sources & File Manifest

| Local File (`models/`) | Original Pack & Asset | Pack Version | License | Source URL | Size (Bytes) |
| :--- | :--- | :--- | :--- | :--- | ---: |
| `sedan.glb` | Car Kit — `sedan.glb` | 3.1 | CC0 1.0 | https://kenney.nl/assets/car-kit | 219,388 |
| `van.glb` | Car Kit — `van.glb` | 3.1 | CC0 1.0 | https://kenney.nl/assets/car-kit | 224,452 |
| `truck.glb` | Car Kit — `delivery-flat.glb` | 3.1 | CC0 1.0 | https://kenney.nl/assets/car-kit | 273,876 |
| `cargo_crate.glb` | City Kit Industrial — `shipping-container-a.glb` | 2.0 | CC0 1.0 | https://kenney.nl/assets/city-kit-industrial | 44,616 |
| `roof_tank.glb` | City Kit Industrial — `detail-tank-large.glb` | 2.0 | CC0 1.0 | https://kenney.nl/assets/city-kit-industrial | 61,312 |
| `barrier.glb` | City Kit Roads — `construction-barrier.glb` | 2.2 | CC0 1.0 | https://kenney.nl/assets/city-kit-roads | 8,928 |
| `streetlamp.glb` | City Kit Roads — `light-square.glb` | 2.2 | CC0 1.0 | https://kenney.nl/assets/city-kit-roads | 8,920 |
| `roadblock.glb` | Factory / Conveyor Kit — `machine-fortified.glb` | 3.0 | CC0 1.0 | https://kenney.nl/assets/conveyor-kit | 36,876 |
| `pipe_rack.glb` | Factory / Conveyor Kit — `pipe-large-long.glb` | 3.0 | CC0 1.0 | https://kenney.nl/assets/conveyor-kit | 32,528 |
| `generator.glb` | Space Kit — `machine_generatorLarge.glb` | 2.0 | CC0 1.0 | https://kenney.nl/assets/space-kit | 10,220 |
| `roof_hvac.glb` | Space Kit — `machine_generator.glb` | 2.0 | CC0 1.0 | https://kenney.nl/assets/space-kit | 28,044 |
| `roof_chimney.glb` | Space Kit — `chimney_detailed.glb` | 2.0 | CC0 1.0 | https://kenney.nl/assets/space-kit | 19,356 |

**Total Payload:** `968,516` bytes (`945.8 KB`), within the `10,485,760` byte (`10 MB`) client asset budget.
