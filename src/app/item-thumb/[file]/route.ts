import { ITEM_THUMBS } from '@/lib/paths'
import { serveHexFile } from '@/lib/serve-file'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params
  return serveHexFile(request, ITEM_THUMBS, file, '.webp', 'image/webp')
}
