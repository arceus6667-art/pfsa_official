import type { Metadata } from "next";
import {enrollmentFee} from '@/lib/program-policy';
import "./globals.css";
import "@/components/responsive-tuning.css";
export const metadata: Metadata = {
  title: "Pramaan Forensics Academy",
  description:
    `Digital Forensics Internship Program: one-month virtual internship with flexible completion. ${enrollmentFee} enrollment. Pramaan Forensics Academy, an initiative of Skill Set Go Edutech.`,
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <script async id="pfsa-google-ads-loader" src="https://www.googletagmanager.com/gtag/js?id=AW-18599003382" />
        <script id="pfsa-google-ads-config" dangerouslySetInnerHTML={{__html: `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
var pfsaReferrer = '';
try { var ref = new URL(document.referrer); pfsaReferrer = ref.origin + ref.pathname; } catch (_) {}
gtag('config', 'AW-18599003382', {
  page_location: window.location.origin + window.location.pathname,
  page_referrer: pfsaReferrer
});`}} />
      </head>
      <body>
        {children}
        <script
          async
          id="pfsa-noupe-chatbot"
          src="https://www.noupe.com/embed/01a2958ca440700082fe8304a912be4077a4.js"
        />
      </body>
    </html>
  );
}

