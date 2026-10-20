const User=require('../models/User');

async function listTenantUsers(){
    try{
const users=await User.find({role:{$in:['TENANT_ADMIN','STAFF']}});
res.json({tenant:req.tenant.slug,count:users.length,users})
    }catch(error){
        next(error);
    }
}
module.exports={listTenantUsers};