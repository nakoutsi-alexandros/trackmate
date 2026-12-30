// Keep existing bookmarks and in-flight Microsoft OAuth callbacks working.
// The intake now renders inside the main TrackMate Tickets layout.
export async function getServerSideProps({ query }) {
  const params = new URLSearchParams({ tab: 'outlook' });
  if (typeof query.error === 'string') params.set('error', query.error.slice(0, 80));
  if (query.connected === '1') params.set('connected', '1');
  return { redirect: { destination: '/?' + params.toString(), permanent: false } };
}
export default function OutlookLiveRedirect() { return null; }
