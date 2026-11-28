import type { Metadata } from "next";
import "./globals.css";
import "@/components/responsive-tuning.css";
export const metadata: Metadata = {
  title: "Pramaan Forensics Academy",
  description:
    "Digital Forensics Internship Program: one-month virtual internship with flexible completion. INR 500 enrollment. Pramaan Forensics Academy, an initiative of Skill Set Go Edutech.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
