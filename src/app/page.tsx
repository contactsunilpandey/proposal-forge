import { ProposalApp } from "@/components/workspace/ProposalApp";
import { currentUser } from "@/lib/auth/session";
import { redirect } from "next/navigation";
export default async function Page() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return <ProposalApp user={{ displayName: user.displayName, email: user.email, role: user.role }} />;
}
