const mongoose=require('mongoose');
const tenantSchema=new mongoose.Schema(
    {
        name:{
            type:String,
            required:[true,'Tenant name is required'],
            trim:true,
        },
        slug:{
            type:String,
            required:[true,'Tenant slug is required'],
            unique:true,
            lowercase:true,
            trim:true,
            match:[/^[a-z0-9-]+$/,'slug can only contain lowercase letters,numbers, and hyphens'],
        },
        businessLicenseUrl:{
type:String,
default:null,

        },
        logoUrl:{
            type:String,
            default:null,
        },
        commissionRate:{
            type:Number,
            required:true,
            min:0,
            max:100,
            default:10,

        },
        isActive:{
            type:Boolean,
            default:false,
        },
        contactPhone:{
            type:String,
            required:true,
            match:[/^\+251[0-9]{9}$/,'phone must be in +251XXXXXXXXX format '],
        },
        contactEmail:{
            type:String,
            required:true,
            lowercase:true,
            trim:true,
        },
    },
    {timestamps:true}
);
module.exports=mongoose.model('Tenant',tenantSchema);