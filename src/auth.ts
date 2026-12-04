import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { prisma } from "@/lib/db";
import { isAllowed, ownerEmail } from "@/lib/env";

/**
 * Google sign-in, limited to ALLOWED_EMAILS. Sessions are signed JWT cookies;
 * the app's own User row is created on first sign-in.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 180 },
  pages: { signIn: "/signin", error: "/signin" },
  trustHost: true,
  callbacks: {
    async signIn({ profile }) {
      return !!profile?.email_verified && isAllowed(profile.email);
    },
    async jwt({ token, profile }) {
      if (profile?.email) {
        const email = profile.email.toLowerCase();
        const isOwner = email === ownerEmail();
        const name = (profile.given_name as string | undefined) ?? profile.name ?? email.split("@")[0];
        const user = await prisma.user.upsert({
          where: { email },
          update: {},
          create: { email, name, role: isOwner ? "owner" : "partner", todayDraftEnabled: isOwner },
        });
        token.uid = user.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.uid) (session.user as { id?: string }).id = token.uid as string;
      return session;
    },
  },
});
