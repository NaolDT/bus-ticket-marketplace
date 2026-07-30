const {AsyncLocalStorage}=require('node:async_hooks');
const Tenant=require('../models/Tenant');

const tenantStorage=new AsyncLocalStorage();

function getCurrentTenantId(){
    const store=tenantStorage.getStore();
return store ?store.tenantId:null;
}

async function resolveTenant(req,res,next){
try{
    const slug=req.params.tenantSlug || req.headers['x-tenant-slug'];
    if(!slug){
        return res.status(400).json({error:'Tenant not specified'});
    }
    const tenant=await Tenant.findOne({slug,isActive:true});
    if(!tenant){
        return res.status(404).json({error:'Tenant not found or inactive'});
    }
    req.tenant=tenant;
    tenantStorage.run({tenantId:tenant._id},()=>{
        next();
    });

}catch(error){
    next(error);
}
}
module.exports={resolveTenant,getCurrentTenantId,tenantStorage};