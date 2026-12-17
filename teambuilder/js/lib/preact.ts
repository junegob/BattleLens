// Local additive shim (not an upstream file; see VENDOR.md).
// The upstream editor imports `../js/lib/preact` as a default Preact namespace. This workspace
// uses the pinned Preact 10.29.x package (same instance as the app).
import * as preact from 'preact';

export default preact;
