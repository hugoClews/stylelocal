import coreWebVitals from 'eslint-config-next/core-web-vitals'
import typescript from 'eslint-config-next/typescript'

const config = [
  { ignores: ['.next/**', 'node_modules/**', 'next-env.d.ts'] },
  ...coreWebVitals,
  ...typescript,
  {
    rules: {
      // Owner-only images are served from loopback route handlers; next/image adds nothing here.
      '@next/next/no-img-element': 'off',
      // This app reads browser-only state (stored theme, resumable session, saved gallery) on
      // mount and must set React state from it. Keep the rule visible, not blocking.
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
]

export default config
