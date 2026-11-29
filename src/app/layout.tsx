import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vibe Check",
  description: "The Brand home every AI agent reads before making anything public.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#FAFAFA] text-[#1F232B] antialiased">{children}</body>
    </html>
  );
}
