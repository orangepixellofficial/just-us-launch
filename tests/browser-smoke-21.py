"""Optional smoke test: Python Playwright + Chromium; uses ONLY mocked HTTP.
Start npm run dev locally first without production secrets."""
from playwright.sync_api import sync_playwright
import json
BASE='http://127.0.0.1:5173'
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    page=b.new_page(viewport={'width':390,'height':844})
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    mode='admin'
    state={'eligible':False,'owner':True,'buyer_approved':True,'member_count':0}
    legal=False
    calls=[]
    def route(r):
        global legal
        path=r.request.url.split(BASE)[-1]
        if path=='/config.js':
            return r.fulfill(content_type='text/javascript',body='window.JUST_US_CONFIG={googleSignIn:true,allowSignup:true,minPasswordLength:12,paymentsEnabled:true,url:"https://example.supabase.co"}')
        if not path.startswith('/api/'):
            return r.continue_()
        body=r.request.post_data_json if r.request.method=='POST' else {}
        if path=='/api/theme': return r.fulfill(json={'theme':'classic'})
        if path=='/api/session': return r.fulfill(json={'user':{'id':'mock-user'}})
        if path=='/api/session/password': return r.fulfill(json={'ok':True})
        if path=='/api/accounts':
            state.update(member_count=2,partner='Partner',access=True)
            return r.fulfill(json={'ok':True})
        if path!='/api/rpc': return r.fulfill(status=404,json={'error':'mock unknown'})
        name=body['name'];calls.append(name)
        if name=='ju10_status':
            data={'admin':True,'mfa_required':False,'mfa_approval_required':False} if mode=='admin' else state
        elif name=='ju10_admin_list':
            data=[{'owner_id':'sample','username':'Sample','partner':'Partner','trial_until':'2099-01-01'}]
        elif name=='ju13_admin_metrics': data={'online_users':3,'registered_users':10}
        elif name=='ju13_admin_feedback':
            return r.fulfill(status=429,json={'error':'Simulated feedback failure','code':'OP_RATE_LIMITED'})
        elif name in ['ju10_admin_reports','ju12_admin_audit','ju18_admin_payments','ju18_payment_list']: data=[]
        elif name=='ju10_owner_consent': state.update(eligible=True);data=None
        elif name=='ju21_legal_status': data=legal
        elif name=='ju21_accept': legal=True;data=None
        elif name=='ju10_choose_username':
            data=body['args']['p_name'];state.update(username=data)
        elif name=='ju10_start_trial':
            state.update(has_trial=True,space='space',active=True,member_count=1,plan='trial',valid_until='2099-01-01')
            data=None
        elif name=='ju20_payment_status': data=True
        elif name=='ju24_checkout_allowed': data={'upiId':'mock@upi'}
        else: return r.fulfill(status=404,json={'error':'mock unknown '+name})
        return r.fulfill(json={'data':data})
    page.route(BASE+'/**',route)
    page.goto(BASE+'/admin')
    page.get_by_text('Sample',exact=True).wait_for()
    page.locator('#admStatus').get_by_text('Unavailable:',exact=False).wait_for()
    assert page.get_by_text('Sample',exact=True).is_visible()
    page.locator('#admActivity').click()
    page.get_by_text('Platform activity').wait_for()
    page.locator('#admFeedback').click()
    page.get_by_text('Simulated feedback failure',exact=False).last.wait_for()
    mode='buyer';page.goto(BASE+'/buyer')
    page.get_by_role('heading',name='Create your private space').wait_for()
    for id,value in [('display','Buyer'),('username','buyer123'),('password','testpassword1'),('confirmPw','testpassword1'),('partnerUser','partner123'),('partnerDisplay','Partner'),('partnerPw','testpassword2'),('partnerConfirm','testpassword2')]:
        page.locator('#'+id).fill(value)
    for id in ['partnerAuthorized','adult','termsAgree','privacyAgree']: page.locator('#'+id).check()
    page.get_by_role('button',name='Create our space').click()
    page.get_by_role('heading',name='Your couple accounts').wait_for()
    page.get_by_role('button',name='View plan').click()
    page.get_by_role('button',name='Manage subscription').click()
    page.get_by_role('link',name='Pay ₹49 via UPI').wait_for()
    page.locator('#paymentPlan').select_option('premium')
    page.get_by_role('link',name='Pay ₹99 via UPI').wait_for()
    assert not errors,errors
    print('PASS: mobile admin partial failure, combined permanent account setup, direct checkout and plan selection; no uncaught browser errors.')
    b.close()
