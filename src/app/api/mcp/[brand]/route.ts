import { handleMcpRequest } from "@/mcp/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ brand: string }> };

async function handle(req: Request, { params }: Ctx) {
  const { brand } = await params;
  return handleMcpRequest(brand, req);
}

export { handle as GET, handle as POST, handle as DELETE };
