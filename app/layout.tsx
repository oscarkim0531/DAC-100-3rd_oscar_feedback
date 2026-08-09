import type { Metadata } from "next";
import "../style.css";

export const metadata: Metadata = {
  title: "Oscar Mentor Desk · DAC100 3기",
  description: "DAC100 3기 선배길잡이를 위한 멘티 인증글·페이스체크·피드백 관리 대시보드",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
