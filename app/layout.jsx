import "./globals.css";
import { PwaProvider } from "../components/PwaInstall";

export const metadata = {
  title: "Painel Psico",
  description: "Avaliação neuropsicológica",
  robots: { index: false, follow: false },
  icons: { icon: "/pwa-icons/192", apple: "/pwa-icons/180" },
  appleWebApp: { capable: true, title: "Painel Psico", statusBarStyle: "default" }
};

export const viewport = { themeColor: "#2f6652" };

export default function RootLayout({ children }) {
  return <html lang="pt-BR"><body><PwaProvider>{children}</PwaProvider></body></html>;
}
