import type { Metadata } from "next";
import "./globals.css";
import "./revamp.css";

export const metadata: Metadata = {
  title: "Proposal assistant",
  description: "Create and review proposals",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
