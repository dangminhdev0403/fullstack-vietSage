import Link from "next/link";

export function AdminDirectoryPager({ path, page, limit, total, search }: {
  path: "/admin/hotels" | "/admin/users";
  page: number;
  limit: number;
  total: number;
  search: string;
}) {
  const pageCount = Math.max(1, Math.ceil(total / limit));
  const href = (nextPage: number) => ({ pathname: path, query: { page: nextPage, ...(search ? { q: search } : {}) } });
  return (
    <nav aria-label="Phân trang" className="flex flex-wrap items-center justify-end gap-2 p-3 text-sm">
      <span>{total} kết quả · Trang {page}/{pageCount}</span>
      {page > 1 && <Link className="inline-flex min-h-11 items-center rounded-lg border px-3" href={href(Math.min(page - 1, pageCount))}>Trước</Link>}
      {page < pageCount && <Link className="inline-flex min-h-11 items-center rounded-lg border px-3" href={href(page + 1)}>Sau</Link>}
    </nav>
  );
}
