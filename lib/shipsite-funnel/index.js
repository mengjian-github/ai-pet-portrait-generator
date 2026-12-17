// Directory resolution for builds without the generated sibling .js file.
// The platform file, when supplied, takes precedence over this module.
export const eventAliases = Object.freeze({ tool_start: 'task_start', tool_success: 'task_complete', tool_error: 'task_error' });
export function installShipsiteFunnel(track, mayReport = () => true) {
  if (window.__shipsiteFunnel) return window.__shipsiteFunnel;
  const seen = new WeakSet();
  function tags(node) {
    const data = node.dataset;
    return { tier: data.product || '', where: data.shipsiteMoment || data.shipsitePaywall || 'page', offer: data.shipsiteOffer || '', experiment: data.experiment || '', variant: data.variant || '' };
  }
  document.addEventListener('click', event => {
    const node = event.target.closest?.('[data-shipsite-cta]');
    if (node && mayReport()) track('cta_click', tags(node));
  }, true);
  const observer = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) if (isIntersecting && mayReport() && !seen.has(target)) {
      seen.add(target);
      track('paywall_shown', tags(target));
      observer.unobserve(target);
    }
  });
  function refresh() {
    document.querySelectorAll('[data-shipsite-paywall]').forEach(el => { if (!seen.has(el)) observer.observe(el); });
  }
  new MutationObserver(refresh).observe(document.body, { subtree: true, childList: true });
  refresh();
  return window.__shipsiteFunnel = { refresh };
}
