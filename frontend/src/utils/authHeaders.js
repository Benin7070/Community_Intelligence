export function getAuthHeaders(extra = {}) {
  const token = localStorage.getItem('auth_token');
  if (token) {
    return { Authorization: `Bearer ${token}`, ...extra };
  }
  return { ...extra };
}
