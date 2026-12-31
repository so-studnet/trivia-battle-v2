import type { Metadata } from "next";
import { AdminDashboardView } from "@/components/AdminDashboard";

export const metadata: Metadata = {
  title: "管理者画面 - 雑学カードバトル",
  // 誰でも開けるが、検索エンジンには載せない
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <AdminDashboardView />;
}
