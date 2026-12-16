import React from 'react';
import { usePipeline } from '../context/PipelineContext';

const PLATFORM_META = [
  {
    key: 'Stack Overflow',
    role: 'Threads with accepted and top-voted answers',
    endpoint: 'api.stackexchange.com',
  },
  {
    key: 'GitHub',
    role: 'Issues, bug reproductions, and maintainer threads',
    endpoint: 'api.github.com',
  },
  {
    key: 'HackerNews',
    role: 'Developer discussions and architectural trade-offs',
    endpoint: 'hn.algolia.com',
  },
];

export default function SourcesView() {
  const { currentData } = usePipeline();
  const sourcesSummary = currentData?.sources_summary || {};
  const posts = currentData?.posts || [];

  const soCount = Number(sourcesSummary['Stack Overflow'] || 0);
  const ghCount = Number(sourcesSummary['GitHub'] || 0);
  const hnCount = Number(sourcesSummary['HackerNews'] || 0);
  const otherKeys = Object.keys(sourcesSummary).filter(
    (k) => !['Stack Overflow', 'GitHub', 'HackerNews'].includes(k)
  );
  const totalCount =
    Object.values(sourcesSummary).reduce((sum, n) => sum + Number(n || 0), 0);

  return (
    <section className="view" aria-label="Data sources">
      <div className="paper">
        <div className="sheet-pad">
          {currentData ? (
            <p className="summary">
              The active answer referenced <b>{totalCount} retrieved {totalCount === 1 ? 'post' : 'posts'}</b>:
              {' '}{soCount} from Stack Overflow, {ghCount} from GitHub, and {hnCount} from Hacker News.
            </p>
          ) : (
            <p className="summary">
              Run a question in the console to see <b>retrieved threads</b> per platform and author
              reputation signals.
            </p>
          )}
        </div>

        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Platform</th>
                <th>What we read</th>
                <th>Endpoint</th>
                <th className="num">Retrieved</th>
              </tr>
            </thead>
            <tbody>
              {PLATFORM_META.map((p) => (
                <tr key={p.key}>
                  <td><b>{p.key}</b></td>
                  <td>{p.role}</td>
                  <td className="code">{p.endpoint}</td>
                  <td className="num">{sourcesSummary[p.key] ?? 0}</td>
                </tr>
              ))}
              {otherKeys.map((k) => (
                <tr key={k}>
                  <td><b>{k}</b></td>
                  <td>Supplementary developer discussions</td>
                  <td className="code">community</td>
                  <td className="num">{sourcesSummary[k]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="paper" style={{ marginTop: '28px' }}>
        <div className="sheet-pad" style={{ paddingBottom: '14px' }}>
          <h2 className="t-head">Posts behind the active answer</h2>
          <p className="t-small t-muted" style={{ marginTop: '2px' }}>
            {posts.length > 0
              ? `Showing ${posts.length} indexed ${posts.length === 1 ? 'post' : 'posts'} with author reputation and vote counts.`
              : currentData
                ? 'Individual raw post bodies were summarized upstream in this run.'
                : 'No posts loaded yet.'}
          </p>
        </div>

        {posts.length === 0 ? (
          <div className="sheet-pad" style={{ borderTop: '1px solid var(--line)' }}>
            <p className="t-small t-muted">
              Submit a query in the Console tab to inspect raw community threads and author reputation scores here.
            </p>
          </div>
        ) : (
          <ul className="posts">
            {posts.map((post, idx) => (
              <li key={post.post_id || idx}>
                <div className="post-who">
                  <b>{post.author?.username || 'contributor'}</b>
                  <span>
                    {post.platform || 'Community'}
                    {post.author?.reputation != null
                      ? `, rep ${Number(post.author.reputation).toLocaleString()}`
                      : ''}
                  </span>
                </div>
                <p className="post-body">{post.body || post.title}</p>
                <div className="post-score">
                  <span>{post.score ?? 0} votes</span>
                  {post.is_accepted && <span className="tag tag-mark">Accepted</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
