require('dotenv').config();
const express=require('express');
const cors=require('cors');
const helmet=require('helmet');
const morgan=require('morgan');
const authRoutes = require('./routes/authRoutes');

const tenantRoutes=require('./routes/tenantRoutes');
const app=express();
app.use(helmet());
app.use(cors());
if(process.env.NODE_ENV==='test'){
    app.use(morgan('dev'));
}
app.use(express.json());
app.use(express.urlencoded({extended:false}));

app.get('/health',(req,res)=>{
    res.json({status:'ok',timestamp:new Date().toISOString()});

});
app.use('/api/tenants',tenantRoutes);
app.use((err,req,res,next)=>{
console.error(err.stack);
res.status(err.status||500).json({error:err.message ||'Internal server error'});
});
app.use('/api/auth', authRoutes);
app.use('/api/tenants', tenantRoutes);
module.exports=app;