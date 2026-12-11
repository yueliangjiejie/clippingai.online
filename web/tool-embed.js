for (const frame of document.querySelectorAll('.tool-frame')) {
  frame.addEventListener('load', () => {
    try {
      const body = frame.contentDocument.body;
      const resize = () => { frame.style.height = Math.max(920, Math.ceil(body.scrollHeight + 20)) + 'px'; };
      new ResizeObserver(resize).observe(body);
      resize();
    } catch {
      frame.style.height = '1200px';
    }
  });
}
