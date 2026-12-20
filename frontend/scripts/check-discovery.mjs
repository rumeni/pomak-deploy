// Validate the actual HTTP responses, not just files in the repository.
import assert from 'node:assert/strict'

export async function checkDiscovery(origin, request = fetch) {
  for (const path of ['/robots.txt', '/llms.txt', '/.well-known/ard.json']) {
    const response = await request(origin + path)
    assert.equal(response.status, 200, path + ' must be reachable')
    const content = await response.text()
    const type = response.headers.get('content-type') ?? ''
    assert.doesNotMatch(content.trimStart(), /^</, path + ' must not return the SPA shell')
    if (path === '/robots.txt') {
      assert.match(type, /^text\/plain\b/i)
      assert.match(content, /^User-agent: \*$/m)
      assert.match(content, /^Allow: \/$/m)
    } else if (path === '/llms.txt') {
      assert.match(type, /^text\/plain\b/i)
      assert.match(content, /^# Pomak$/m)
      assert.match(content, /^- \[.+\]\(https:\/\/pomak-web\.vercel\.app\//m)
    } else {
      assert.match(type, /^application\/json\b/i)
      const { entries } = JSON.parse(content)
      assert.ok(Array.isArray(entries) && entries.length > 0)
      for (const entry of entries) {
        assert.match(entry.identifier, /^urn:air:pomak-web\.vercel\.app:/)
        assert.ok(entry.displayName && entry.type)
        assert.equal(entry.url, 'https://pomak-web.vercel.app/llms.txt')
        assert.equal(entry.data, undefined)
        assert.ok(entry.representativeQueries.length >= 2)
      }
    }
    console.log('OK discovery ' + path)
  }
}
