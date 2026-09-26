import { test } from '@japa/runner'
import { buildUserFilter, escapeFilterValue } from '#services/ldap_service'
import { mapClaims } from '#services/oidc_service'
import { ExternalAuthError } from '#services/external_auth'

test.group('LDAP : filtre', () => {
  test('les caractères spéciaux de l’identifiant sont échappés (pas d’injection de filtre)', ({ assert }) => {
    assert.equal(escapeFilterValue('jdupont'), 'jdupont')
    assert.equal(escapeFilterValue('*)(uid=*'), '\\2a\\29\\28uid=\\2a')
    assert.equal(escapeFilterValue('a\\b'), 'a\\5cb')
    assert.equal(escapeFilterValue('a\0b'), 'a\\00b')
    assert.equal(buildUserFilter({ login_attribute: 'uid', extra_filter: null }, 'x)(|(uid=*'), '(uid=x\\29\\28|\\28uid=\\2a)')
    assert.equal(buildUserFilter({ login_attribute: 'sAMAccountName', extra_filter: '(memberOf=CN=ipam,DC=ex,DC=fr)' }, 'bob'), '(&(sAMAccountName=bob)(memberOf=CN=ipam,DC=ex,DC=fr))')
  })
})

test.group('OIDC : contrôles d’identité', () => {
  const google = { type: 'google' as const, config: { client_id: 'x.apps.googleusercontent.com', hosted_domain: 'Exemple.fr', public_url: 'https://ipam.exemple.fr' } }
  const ms = { type: 'microsoft' as const, config: { tenant_id: '11111111-2222-3333-4444-555555555555', client_id: 'c', public_url: 'https://ipam.exemple.fr' } }
  const code = (fn: () => unknown) => {
    try {
      fn()
    } catch (e) {
      return e instanceof ExternalAuthError ? e.code : 'autre'
    }
    return null
  }

  test('Google : domaine hébergé et e-mail vérifié exigés', ({ assert }) => {
    const ok = mapClaims(google, { sub: '123', email: 'Bob@Exemple.fr', email_verified: true, hd: 'exemple.fr', given_name: 'Bob', family_name: 'L' })
    assert.deepEqual(ok, { subject: '123', email: 'bob@exemple.fr', firstName: 'Bob', lastName: 'L' })
    assert.equal(code(() => mapClaims(google, { sub: '1', email: 'bob@gmail.com', email_verified: true })), 'denied') // compte grand public, pas de hd
    assert.equal(code(() => mapClaims(google, { sub: '1', email: 'bob@autre.fr', email_verified: true, hd: 'autre.fr' })), 'denied')
    assert.equal(code(() => mapClaims(google, { sub: '1', email: 'bob@exemple.fr', email_verified: false, hd: 'exemple.fr' })), 'no_email')
    assert.equal(code(() => mapClaims(google, { sub: '1', email: 'bob@exemple.fr', email_verified: 'true', hd: 'exemple.fr' })), 'no_email') // pas de coercition
    assert.equal(code(() => mapClaims(google, { email: 'bob@exemple.fr', email_verified: true, hd: 'exemple.fr' })), 'failed')
  })

  test('Microsoft : locataire exigé, identifiant stable = tid + oid', ({ assert }) => {
    const ok = mapClaims(ms, { tid: '11111111-2222-3333-4444-555555555555', oid: 'abc', sub: 'zzz', preferred_username: 'Bob@Exemple.fr', name: 'Bob L', given_name: 'Bob', family_name: 'L' })
    assert.equal(ok.subject, '11111111-2222-3333-4444-555555555555:abc')
    assert.equal(ok.email, 'bob@exemple.fr')
    assert.equal(mapClaims(ms, { tid: '11111111-2222-3333-4444-555555555555', oid: 'abc', email: 'a@b.fr' }).email, 'a@b.fr')
    assert.equal(code(() => mapClaims(ms, { tid: '99999999-2222-3333-4444-555555555555', oid: 'abc', email: 'a@b.fr' })), 'denied')
    assert.equal(code(() => mapClaims(ms, { oid: 'abc', email: 'a@b.fr' })), 'denied')
    assert.equal(code(() => mapClaims(ms, { tid: '11111111-2222-3333-4444-555555555555', oid: 'abc', preferred_username: 'pas-un-mail' })), 'no_email')
  })
})
