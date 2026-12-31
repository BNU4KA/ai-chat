// A token rotation keeps the current UI alive. A different account invalidates
// both pending requests and continuations, even after switching back to it.
let scope = { owner: null as string | null, controller: new AbortController() };

export function bindAccount(owner: string | null) {
  if (scope.owner === owner) return;
  const previous = scope;
  scope = { owner, controller: new AbortController() };
  previous.controller.abort();
}

export function accountScope() {
  return { owner: scope.owner, signal: scope.controller.signal };
}
