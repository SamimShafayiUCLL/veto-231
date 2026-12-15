// Shared by the browser suites (real headless Chrome or Edge). Without a browser they are skipped, unless VETO_REQUIRE_BROWSER=1: then
// the suite fails at load, so a release gate (tools/publish.sh sets it) can never pass because the browser tests quietly did not run.
export function requireBrowser(found) {
  if (!found && process.env.VETO_REQUIRE_BROWSER === '1') {
    throw new Error('VETO_REQUIRE_BROWSER=1 but no Chrome or Edge was found (install one, or set VETO_CHROME to its path): the browser suites must run, not skip');
  }
  return found;
}
