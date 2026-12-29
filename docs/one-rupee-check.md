# Private ₹1 customer checkout

The old Owner order form has been retired. Keep the existing owner_gateway_check row and table for late signed callbacks and reconciliation. Do not run setup or rollback SQL. Remove the obsolete FAMGATEWAY_DIAGNOSTIC_UNTIL setting when next deploying. No new variables or migrations are needed.

1. Keep RENTAL_BOOKINGS_ENABLED=false in Production and Stop new orders on in Control Centre. Leave maintenance and manual fallback off. Keep both gateway switches off during reconciliation. Check that the terms are approved, delivery is configured, at least one area is eligible and the hold is at least 11 minutes. Use an available campaign date. No supplier, equipment, public price or inventory change is needed.
2. As Owner open Products → Check previous ₹1 payment. This reads the existing record and checks expiry with FamGateway or recognises an already verified signed payment. Match the result with FamGateway Transactions and the receiving statement. If pending, unavailable, credited without verification or inconsistent, stop. For a missing success notification request redelivery of the original signed event from FamGateway. Never clear the record or pay again to resolve uncertainty.
3. Obtain separate approval for one new real ₹1 test with an independent consenting payer. Confirm merchant permission and agree how to return the payment. Only then set FAMGATEWAY_LIVE_ENABLED=true and RENTAL_FAMGATEWAY_ENABLED=true in Vercel Production, keeping RENTAL_BOOKINGS_ENABLED=false. Redeploy the reviewed revision. Confirm the public /rent page remains paused.
4. Recheck Products, enter a package name and invited email, confirm reconciliation and approval and create the private link. Share it privately. It expires in one hour. Replacing an unused invitation invalidates the previous link. The guest needs their email code, no staff login. Use an eligible address and illustrative date. No equipment is due.
5. Check ₹1 and the receiving account. Pay once using either the dynamic QR or the hosted checkout. If interrupted use Track or the original checkout. Do not create another order. Even an expired or uncertain attempt consumes the invitation.
6. Match the ESC-TEST order in Orders and Products with customer tracking, Confirmed status, matched signed webhook, one PDF receipt in the inbox, FamGateway success and a single ₹1 credit on the receiving statement. Resend acceptance alone does not prove inbox delivery. Verify no allocation or rental revenue. Stop on any discrepancy.
7. Disable both gateway switches and redeploy with bookings still false after the test, or immediately to suspend checkout. Existing provider orders can remain payable until provider expiry. Keep callbacks active and reconcile any debits. Public launch requires separate approval and normal inventory, commercial and pricing checks.

Cloud regression test with Chromium installed in the runner, using loopback and mocked external services only

    npm test
    npm run build
    node --import tsx tests/private-customer.cjs
