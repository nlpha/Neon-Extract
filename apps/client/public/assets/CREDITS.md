# Client 3D Asset Credits

All `.glb` models in `apps/client/public/assets/models/` are sourced from official **Kenney** 3D asset packs released under **Creative Commons Zero (CC0 1.0 Universal — Public Domain)** (`https://creativecommons.org/publicdomain/zero/1.0/`).

For web runtime unification, colormap-atlas and PBR models were normalized via `scripts/prepareAssets.mjs` into self-contained semantic material primitives (`noir_body`, `noir_dark_steel`, `noir_alloy_trim`, `noir_tire`, `noir_glass`, `noir_amber_light`, `noir_crimson_light`) with external/embedded textures, samplers, and vertex colors removed, and all materials are remapped at runtime through `createCyberpunkWorldMaterial` with `NearestFilter` PBR maps and uniform `20 px/m` world-space UVs.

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
| `train_locomotive.glb` | Train Kit — `train-diesel-a.glb` | 1.1 | CC0 1.0 | https://kenney.nl/assets/train-kit | 109,728 |
| `train_boxcar.glb` | Train Kit — `train-carriage-box.glb` | 1.1 | CC0 1.0 | https://kenney.nl/assets/train-kit | 69,744 |
| `train_tanker.glb` | Train Kit — `train-carriage-tank-large.glb` | 1.1 | CC0 1.0 | https://kenney.nl/assets/train-kit | 75,308 |
| `train_flatbed.glb` | Train Kit — `train-carriage-flatbed.glb` | 1.1 | CC0 1.0 | https://kenney.nl/assets/train-kit | 70,520 |
| `rail_buffer.glb` | Train Kit — `track-detailed.glb` | 1.1 | CC0 1.0 | https://kenney.nl/assets/train-kit | 10,404 |
| `police_cruiser.glb` | Car Kit — `police.glb` | 3.1 | CC0 1.0 | https://kenney.nl/assets/car-kit | 138,568 |
| `ambulance_van.glb` | Car Kit — `ambulance.glb` | 3.1 | CC0 1.0 | https://kenney.nl/assets/car-kit | 165,468 |
| `hatchback.glb` | Car Kit — `hatchback-sports.glb` | 3.1 | CC0 1.0 | https://kenney.nl/assets/car-kit | 138,708 |
| `suv_armored.glb` | Car Kit — `suv-luxury.glb` | 3.1 | CC0 1.0 | https://kenney.nl/assets/car-kit | 124,092 |
| `semi_hauler.glb` | Car Kit — `truck.glb` | 3.1 | CC0 1.0 | https://kenney.nl/assets/car-kit | 124,348 |
| `truck_flatbed.glb` | Car Kit — `truck-flat.glb` | 3.1 | CC0 1.0 | https://kenney.nl/assets/car-kit | 146,176 |
| `wreck_chassis.glb` | Car Kit — `delivery.glb` (charred wreck normalization) | 3.1 | CC0 1.0 | https://kenney.nl/assets/car-kit | 166,748 |
| `jersey_barrier.glb` | Retro Urban Kit — `detail-barrier-strong-type-a.glb` | 2.0 | CC0 1.0 | https://kenney.nl/assets/retro-urban-kit | 4,036 |
| `bollard_post.glb` | Retro Urban Kit — `detail-block.glb` | 2.0 | CC0 1.0 | https://kenney.nl/assets/retro-urban-kit | 2,836 |
| `dumpster.glb` | City Kit Roads — `dumpster.glb` | 2.2 | CC0 1.0 | https://kenney.nl/assets/city-kit-roads | 18,124 |
| `container_b.glb` | City Kit Industrial — `shipping-container-b.glb` | 2.0 | CC0 1.0 | https://kenney.nl/assets/city-kit-industrial | 48,724 |
| `transformer_unit.glb` | Factory / Conveyor Kit — `machine-window.glb` | 3.0 | CC0 1.0 | https://kenney.nl/assets/conveyor-kit | 51,424 |
| `cooling_tank.glb` | City Kit Industrial — `detail-tank.glb` | 2.0 | CC0 1.0 | https://kenney.nl/assets/city-kit-industrial | 22,624 |
| `radar_dish.glb` | Space Kit — `satelliteDish_large.glb` | 2.0 | CC0 1.0 | https://kenney.nl/assets/space-kit | 32,876 |
| `smokestack.glb` | City Kit Industrial — `chimney-large.glb` | 2.0 | CC0 1.0 | https://kenney.nl/assets/city-kit-industrial | 15,716 |
| `roof_crane.glb` | Factory / Conveyor Kit — `crane.glb` | 3.0 | CC0 1.0 | https://kenney.nl/assets/conveyor-kit | 38,084 |
| `security_booth.glb` | Factory / Conveyor Kit — `structure-window.glb` | 3.0 | CC0 1.0 | https://kenney.nl/assets/conveyor-kit | 14,496 |
| `floodlight.glb` | City Kit Roads — `light-curved-double.glb` | 2.2 | CC0 1.0 | https://kenney.nl/assets/city-kit-roads | 11,432 |

**Total Payload:** `2,568,700` bytes (`2.45 MB` across `35` models), well within the `8.5 MB` (`8,912,896` byte) Phase 5 target and `10,485,760` byte (`10 MB`) client asset budget.
