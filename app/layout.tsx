export const metadata = {
  title: "Inngest Trial",
  description: "Inngest AI Workflow Trial",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
