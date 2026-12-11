import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { periodOf, ridersInEvent, subscriptionState, type RcSubscription } from './subscriptionSync';

const NOW = new Date('2027-03-10T12:00:00Z');
const ms = (iso: string) => Date.parse(iso);
const RIDER = '0b9f6a1e-3c2d-4e5f-8a7b-1c2d3e4f5a6b';
const OTHER = '9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d';

const monthly = (overrides: Partial<RcSubscription> = {}): RcSubscription => ({
  id: 'sub1',
  product_id: 'swingarm_pro_monthly',
  starts_at: ms('2027-02-24T10:00:00Z'),
  current_period_ends_at: ms('2027-04-10T10:00:00Z'),
  ends_at: ms('2027-04-10T10:00:00Z'),
  gives_access: true,
  auto_renewal_status: 'will_renew',
  status: 'active',
  environment: 'production',
  store: 'stripe',
  management_url: 'https://link.com/manage',
  ...overrides,
});

describe('subscriptionState', () => {
  it('has nothing for a rider RevenueCat has nothing for', () => {
    assert.equal(subscriptionState([], [], NOW), null);
  });

  it('saves a running, renewing subscription until the entitlement’s end', () => {
    const state = subscriptionState([{ entitlement_id: 'pro', expires_at: ms('2027-04-10T10:00:00Z') }], [monthly()], NOW);
    assert.deepEqual(state, {
      store: 'stripe',
      product_id: 'swingarm_pro_monthly',
      period: 'monthly',
      expires_at: '2027-04-10T10:00:00.000Z',
      will_renew: true,
      in_trial: false,
      billing_issue_at: null,
      first_purchased_at: '2027-02-24T10:00:00.000Z',
      management_url: 'https://link.com/manage',
      sandbox: false,
    });
  });

  it('takes the entitlement’s end over the period’s, for a grace period', () => {
    const grace = monthly({ status: 'in_grace_period', current_period_ends_at: ms('2027-03-09T10:00:00Z'), ends_at: ms('2027-03-09T10:00:00Z') });
    const state = subscriptionState([{ entitlement_id: 'pro', expires_at: ms('2027-03-25T10:00:00Z') }], [grace], NOW)!;
    assert.equal(state.expires_at, '2027-03-25T10:00:00.000Z');
    assert.equal(state.billing_issue_at, NOW.toISOString());
  });

  it('marks a trial, and a cancelled one as not renewing', () => {
    const trial = monthly({ status: 'trialing', auto_renewal_status: 'will_not_renew', environment: 'sandbox', store: 'app_store' });
    const state = subscriptionState([{ entitlement_id: 'pro', expires_at: ms('2027-03-24T10:00:00Z') }], [trial], NOW)!;
    assert.equal(state.in_trial, true);
    assert.equal(state.will_renew, false);
    assert.equal(state.sandbox, true);
    assert.equal(state.store, 'app_store');
  });

  it('saves an ended subscription as ended, never later than now', () => {
    const ended = monthly({ gives_access: false, status: 'expired', auto_renewal_status: 'will_not_renew', ends_at: ms('2027-03-01T10:00:00Z'), current_period_ends_at: ms('2027-03-01T10:00:00Z') });
    const state = subscriptionState([], [ended], NOW)!;
    assert.equal(state.expires_at, '2027-03-01T10:00:00.000Z');
    assert.equal(state.will_renew, false);
    // A refund can end access before the period would have.
    const refunded = monthly({ gives_access: false, status: 'expired' });
    assert.equal(subscriptionState([], [refunded], NOW)!.expires_at, NOW.toISOString());
  });

  it('picks the subscription giving access over an older ended one', () => {
    const old = monthly({ id: 'old', product_id: 'swingarm_pro_yearly', gives_access: false, status: 'expired', starts_at: ms('2026-01-01T00:00:00Z'), ends_at: ms('2027-01-01T00:00:00Z') });
    const state = subscriptionState([{ entitlement_id: 'pro', expires_at: ms('2027-04-10T10:00:00Z') }], [old, monthly()], NOW)!;
    assert.equal(state.period, 'monthly');
    assert.equal(state.first_purchased_at, '2026-01-01T00:00:00.000Z');
  });

  it('keeps Pro that doesn’t end, granted in RevenueCat without a subscription', () => {
    const state = subscriptionState([{ entitlement_id: 'pro', expires_at: null }], [], NOW)!;
    assert.equal(state.store, 'promotional');
    assert.equal(state.expires_at, null);
    assert.equal(state.will_renew, false);
  });

  it('reads times given as strings', () => {
    const state = subscriptionState([{ entitlement_id: 'pro', expires_at: '2027-04-10T10:00:00Z' }], [monthly({ starts_at: String(ms('2027-02-24T10:00:00Z')) })], NOW)!;
    assert.equal(state.expires_at, '2027-04-10T10:00:00.000Z');
    assert.equal(state.first_purchased_at, '2027-02-24T10:00:00.000Z');
  });
});

describe('periodOf', () => {
  it('reads monthly and yearly from product ids', () => {
    assert.equal(periodOf('swingarm_pro_monthly'), 'monthly');
    assert.equal(periodOf('pro:yearly'), 'yearly');
    assert.equal(periodOf('pro_annual'), 'yearly');
    assert.equal(periodOf('lifetime'), null);
    assert.equal(periodOf(null), null);
  });
});

describe('ridersInEvent', () => {
  it('names each rider once, skipping anonymous ids', () => {
    assert.deepEqual(
      ridersInEvent({ type: 'RENEWAL', app_user_id: RIDER, original_app_user_id: '$RCAnonymousID:abc', aliases: [RIDER.toUpperCase(), '$RCAnonymousID:abc'] }),
      [RIDER]
    );
  });

  it('names both sides of a transfer', () => {
    assert.deepEqual(ridersInEvent({ type: 'TRANSFER', transferred_from: [RIDER], transferred_to: [OTHER] }).sort(), [RIDER, OTHER].sort());
  });

  it('ignores test events', () => {
    assert.deepEqual(ridersInEvent({ type: 'TEST', app_user_id: RIDER }), []);
  });
});
