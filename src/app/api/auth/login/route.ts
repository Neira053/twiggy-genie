import { NextResponse } from "next/server";
import { errorResponse, parseBody } from "@/lib/http";
import { LoginInput, login, profileView } from "@/lib/commerce/users";
import { SESSION_COOKIE, createSessionJwt, sessionCookieOptions } from "@/lib/auth/session";

export async function POST(req: Request) {
  try {
    const user = await login(await parseBody(req, LoginInput));
    const res = NextResponse.json({ user: profileView(user) });
    res.cookies.set(SESSION_COOKIE, await createSessionJwt(user.id), sessionCookieOptions());
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
