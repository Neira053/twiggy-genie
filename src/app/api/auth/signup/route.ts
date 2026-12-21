import { NextResponse } from "next/server";
import { errorResponse, parseBody } from "@/lib/http";
import { SignupInput, signup, profileView } from "@/lib/commerce/users";
import { SESSION_COOKIE, createSessionJwt, sessionCookieOptions } from "@/lib/auth/session";

export async function POST(req: Request) {
  try {
    const user = await signup(await parseBody(req, SignupInput));
    const res = NextResponse.json({ user: profileView(user) }, { status: 201 });
    res.cookies.set(SESSION_COOKIE, await createSessionJwt(user.id), sessionCookieOptions());
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
