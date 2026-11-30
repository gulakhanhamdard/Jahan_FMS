export const MAX_PAGE_SIZE = 200;

// Pagination is opt-in so existing clients keep receiving plain arrays. New
// clients can send ?page=1&pageSize=50 and receive a bounded page + total.
export const paginationFor = (query = {}) => {
  const page = Number(query.page);
  const pageSize = Number(query.pageSize);

  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1) {
    return null;
  }

  return {
    page,
    pageSize: Math.min(pageSize, MAX_PAGE_SIZE),
    take: Math.min(pageSize, MAX_PAGE_SIZE),
    skip: (page - 1) * Math.min(pageSize, MAX_PAGE_SIZE),
  };
};

export const paginatedResult = (items, total, pagination) => ({
  items,
  total,
  page: pagination.page,
  pageSize: pagination.pageSize,
});
