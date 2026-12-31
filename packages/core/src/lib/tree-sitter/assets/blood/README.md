# Blood parser

`tree-sitter-blood.wasm` and `highlights.scm` come from `editors/tree-sitter` in
[anomalyco/blood](https://github.com/anomalyco/blood) at v0.0.28 (MIT, see `LICENSE`).

Rebuild the wasm from a copy of that directory with tree-sitter CLI 0.26:

```sh
tree-sitter generate
tree-sitter build --wasm -o tree-sitter-blood.wasm .
```
