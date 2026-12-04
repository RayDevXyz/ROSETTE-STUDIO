# Contributing to Rosette Studio

Thanks for helping! Bug fixes, new plate presets, new holder types, print-test results and documentation improvements are all welcome.

## How to contribute

1. **Fork** the repository and create a branch for your change.
2. **Edit the sources in `src/`**, not `index.html` (that file is generated).
3. **Rebuild** the single-file app:
   ```bash
   python3 build.py
   ```
4. **Run the tests** (Node.js; the STL check also needs Python 3 with NumPy):
   ```bash
   node tests/test_core.js
   node tests/test_split.js
   node tests/test_collide.js
   python3 tests/check_stl.py tests/out
   ```
   Every STL must report `OK` (watertight).
5. **Open a pull request** that says what changed and why. Include a screenshot if the UI changed.

## Print-test reports

Have you printed a holder or plate? Open an issue with:
- printer, filament, layer height and slicer;
- the holder type and the fit settings you used (wood gap, crush rib, socket rib);
- whether it was too loose, right, or too tight, ideally with a photo.

These reports help tune the default tolerances for everyone.

## Licensing of contributions

Rosette Studio is licensed under **CC BY-NC-SA 4.0** (see [LICENSE](LICENSE)). By submitting a contribution, you agree that it is licensed under the same terms, and that you have the right to contribute it.

Please don't add code, fonts, images or models that carry an incompatible license.
