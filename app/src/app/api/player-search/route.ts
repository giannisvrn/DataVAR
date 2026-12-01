import { type NextRequest, NextResponse } from "next/server";
import { quickSearch } from "@/lib/players";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q") ?? "";
  try {
    return NextResponse.json({ players: await quickSearch(q) });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ players: [], error: "Couldn't reach the database" }, { status: 503 });
  }
}
