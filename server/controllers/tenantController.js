const Tenant=require('../models/Tenant');

async function registerTenant(req,res,next){
try{
const {name,slug,contactPhone,contactEmail,commissionRate}=req.body;
const existing=await Tenant.findOne({slug});
if(existing){
    return res.status(409).json({error: 'Slug already taken'});
}
const tenant=await Tenant.create({
    name,
    slug,
    contactPhone,
    contactEmail,
    isActive:false, 
})

res.status(201).json({
    message:'Tenant registered. Awaiting super Admin approval.',
    tenant
    ,
});

}catch(error){
next(error);
}
}



async function approveTenant(req, res, next) {
  try {
    const { id } = req.params;

    const tenant = await Tenant.findByIdAndUpdate(
      id,
      { isActive: true },
      { new: true, runValidators: true }
    );

    if (!tenant) {
      return res.status(404).json({ error: 'Tenant not found' });
    }

    res.json({ message: 'Tenant approved and activated', tenant });
  } catch (error) {
    next(error);
  }
}

module.exports = { registerTenant, approveTenant };

