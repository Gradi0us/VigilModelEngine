if ('serviceWorker' in navigator && !('__TAURI_INTERNALS__' in window) && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => {
      document.documentElement.dataset.offlineShell = 'ready';
      window.dispatchEvent(new Event('vigil-offline-ready'));
    }).catch(error => {
      document.documentElement.dataset.offlineShell = 'unavailable';
      console.warn('Offline installation failed', error);
    });
  });
}
