// Apply the cached theme before the application or its styles render.
(() => {
  let preference = 'system';
  try {
    preference = localStorage.getItem('dayweave.appearance') || 'system';
  } catch {}
  const dark =
    preference === 'dark' ||
    (preference === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  // Material HCT surface roles; keep in sync with npm run theme:generate.
  document.documentElement.style.backgroundColor = dark ? '#111318' : '#f9f9ff';
  try {
    const colors = JSON.parse(localStorage.getItem('dayweave.palette') || 'null')?.colors?.[
      dark ? 'dark' : 'light'
    ];
    for (const [role, color] of Object.entries(colors || {})) {
      if (/^[a-zA-Z]+$/.test(role) && /^#[0-9a-f]{6}$/i.test(color))
        document.documentElement.style.setProperty(
          `--md-sys-color-${role.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`,
          color,
        );
    }
    if (/^#[0-9a-f]{6}$/i.test(colors?.surface))
      document.documentElement.style.backgroundColor = colors.surface;
  } catch {}
})();
