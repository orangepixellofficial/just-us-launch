export const PAYMENT_PLANS=Object.freeze({basic:49,premium:99});
export function validReference(value){return typeof value==='string'&&/^\d{12}$/.test(value.trim())}
export function paymentLink(upiId,plan){
 if(typeof upiId!=='string'||!(/^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+$/).test(upiId)||!Object.hasOwn(PAYMENT_PLANS,plan))throw Error('Payment is not configured.');
 const params=new URLSearchParams({pa:upiId,pn:'Orange Pixel',am:PAYMENT_PLANS[plan].toFixed(2),cu:'INR',tn:'Just Us '+plan+' - 30 days'});
 return 'upi://pay?'+params.toString();
}
