require('dotenv').config();
const mongoose=require('mongoose');
const Tenant=require('../models/Tenant');

async function activate(){
 const slug=process.argv[2];
if(!slug){
    console.error('Usage:node scripts/activateTenant.js <slug>');
    process.exit(1);
}
await mongoose.connect(process.env.MONGODB_URI);
const tenant=await Tenant.findOneAndUpdate({slug},{isActive:true},{new:true});
console.log(tenant ? `activated ${tenant.name} (${tenant.slug})`:`tenant not found`);
await mongoose.disconnect();
}
activate();