export default {
  styleOverrides: {
    // Use literal surfaces so Expressive Code can calculate token contrast.
    codeBackground: ({ theme }) => theme.type === 'dark' ? '#232c27' : '#eff1ea',
    borderColor: 'var(--sl-color-hairline)',
    borderRadius: '0.15rem',
    borderWidth: '1px',
    codeFontFamily:
      "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    codeFontSize: '0.84rem',
    codeLineHeight: '1.6',
    uiFontFamily:
      "'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    frames: {
      editorTabBarBackground: 'var(--sl-color-gray-7)',
      editorActiveTabBackground: ({ resolveSetting }) => resolveSetting('codeBackground'),
      terminalTitlebarBackground: 'var(--sl-color-gray-7)',
      terminalBackground: ({ resolveSetting }) => resolveSetting('codeBackground'),
      shadowColor: 'transparent',
    },
  },
};
