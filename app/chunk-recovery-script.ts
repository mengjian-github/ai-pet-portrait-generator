// Chunk-error recovery: a failed lazy export must never reload the page and
// lose a sample or the visitor's edits. This entry point pulls the recovery
// script in as part of the page's own JavaScript bundle, so it needs no
// inline <script> and no dangerouslySetInnerHTML in authored JSX.
// components/chunk-recovery.tsx is side-effect only: loading it installs the
// capture-phase listeners. Keep this a plain import — the export must never
// become a function, a variable or a default export.
import "../components/chunk-recovery";
