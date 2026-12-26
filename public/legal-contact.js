const cfg=window.JUST_US_CONFIG||{},node=document.getElementById('legalContact');
if(node){
 const add=(label,value)=>{const p=document.createElement('p');const b=document.createElement('strong');b.textContent=label+': ';p.append(b);p.append(document.createTextNode(value||'Not configured — contact must be published before public launch.'));node.append(p)};
 add('Service operator',cfg.businessName);add('Business address',cfg.businessAddress);add('Grievance officer',cfg.grievanceName);
 const email=cfg.grievanceEmail||cfg.supportEmail;
 const p=document.createElement('p');p.textContent='Grievance / abuse / legal requests: ';
 if(email){const a=document.createElement('a');a.href='mailto:'+email;a.textContent=email;p.append(a)}else p.append('Not configured — do not launch until a monitored contact is available.');
 node.append(p);
 if(cfg.supportEmail&&cfg.supportEmail!==email){const support=document.createElement('p'),a=document.createElement('a');support.textContent='Account, billing and privacy support: ';a.href='mailto:'+cfg.supportEmail;a.textContent=cfg.supportEmail;support.append(a);node.append(support)}
}
