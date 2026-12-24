"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Today" },
  { href: "/inbox", label: "Inbox" },
  { href: "/home", label: "Home" },
  { href: "/vault", label: "Ideas" },
  { href: "/settings", label: "Settings" },
];

export function Nav() {
  const path = usePathname();
  const on = (href: string) => (href === "/" ? path === "/" || path === "/review" : path === href || path.startsWith(`${href}/`));
  return (
    <nav className="nav" aria-label="Main">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className={on(l.href) ? "on" : ""} aria-current={on(l.href) ? "page" : undefined}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
