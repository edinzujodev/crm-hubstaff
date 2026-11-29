import Link from "next/link";

/**
 * A staff member's name, linking to their HR page (time off, balance, absences). With `link` false (the viewer may not
 * open that page) it is plain text, so nobody is sent to a page that turns them away.
 */
export function PersonLink({ id, name, link = true, className = "" }: { id: number; name: string; link?: boolean; className?: string }) {
  if (!link) return <span className={className}>{name}</span>;
  return (
    <Link href={`/hr/people/${id}`} className={`hover:underline ${className}`} title={`Open ${name}'s HR page`}>
      {name}
    </Link>
  );
}
