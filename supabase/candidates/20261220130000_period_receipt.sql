begin;
alter table tutor_private.renewal_receipts
 add column sequence_no integer check(sequence_no between 2 and 999),
 add column processed_at timestamptz,
 add unique(subscription,sequence_no);
-- Keep the production gateway disabled. Only a verified backend may submit a receipt.
create function public.renew_period_receipt(order_no text,serial text,amount integer,sequence_no integer,processed timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
declare s tutor_private.v57_ecpay_subscriptions%rowtype;
 tx text:='period:'||serial; previous integer;
begin
 if serial is null or serial !~ '^[1-9][0-9]{0,18}$' or processed is null or processed>clock_timestamp()
  or sequence_no is null or sequence_no not between 2 and 999 then raise exception 'invalid receipt';end if;
 select * into strict s from tutor_private.v57_ecpay_subscriptions where merchant_trade_no=order_no for update;
 if s.amount_twd is distinct from amount then raise exception 'unexpected amount';end if;
 if exists(select from tutor_private.renewal_receipts r where r.trade=tx and r.subscription=s.id
  and r.sequence_no=renew_period_receipt.sequence_no and r.processed_at=processed) then return true;end if;
 select coalesce(max(r.sequence_no),1) into previous from tutor_private.renewal_receipts r where r.subscription=s.id;
 if sequence_no<>previous+1 or processed<=s.last_payment_at
  or not exists(select from tutor_private.renew_eligible where id=s.id)
 then raise exception 'needs reconciliation';end if;
 if not tutor_private.renew_paid(s.id,tx,amount,(processed at time zone 'Asia/Taipei')::date)
  then raise exception 'invalid receipt order';end if;
 update tutor_private.renewal_receipts set sequence_no=renew_period_receipt.sequence_no,processed_at=processed where trade=tx;
 update tutor_private.v57_ecpay_subscriptions set last_payment_at=processed where id=s.id;
 return true;
end;$$;
revoke all on function public.renew_period_receipt(text,text,integer,integer,timestamptz) from public,anon,authenticated,service_role;
-- No service grant until live reconciliation and cancellation are separately approved.
commit;
