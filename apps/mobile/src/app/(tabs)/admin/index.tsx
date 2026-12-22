import { AdminHome } from "@/features/adminMode/AdminHome";

/** Admin mode's root (038; the `admin` folder keeps its name, ADR 0021): the Season screen, or a league-only admin's league. */
export default function AdminIndex() {
  return <AdminHome />;
}
