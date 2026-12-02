# OpenIndustries native runtime and rendering

Local scene validation, native rendering, MuJoCo physics, declarative JSON workcells and live runtime tools. Local coordinates use meters and Y-up for OI scenes. These modules do not require geographic services.

See [native rendering](../../docs/native-render.md) and [live runtime](../../docs/wasm-live-runtime.md) for installation, CLI usage and verification. The local scene validation tests can run with Python's standard library:

```sh
python -m unittest discover -s tools/native-runtime -p test_scene_validation.py -v
```

The previous geographic exporter and viewer have been retired. The MIT license is retained for the relocated code and fixture; it does not relicense external assets or other repository content.
