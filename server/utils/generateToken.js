const jwt=require('jsonwebtoken');
function generateToken(user){
    return jwt.sign(
        {
            userId:user._id,
            role:user.role,
            tenantId:user.tenantId || null
        },
        process.env.JWT_SECRET,
        { expiresIn: '30d' }
    );
}
module.exports=generateToken;