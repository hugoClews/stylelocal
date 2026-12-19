import type { NextConfig } from 'next'

/**
 * StyleLocal runs as a single long-lived Node server on loopback: in-memory jobs,
 * the SQLite gallery and sharp all live in that one process.
 * Never deploy this to a serverless/edge target — background batches would be lost.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Native addons must stay external so they are loaded from node_modules at runtime.
  serverExternalPackages: ['better-sqlite3', 'sharp'],
  experimental: {
    // A single uploaded photo arrives as a base64 data URL in a JSON body.
    serverActions: { bodySizeLimit: '24mb' },
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
    ]
  },
}

export default nextConfig
