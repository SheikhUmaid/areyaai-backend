import User from "../models/user.model.js";
import jwt from "jsonwebtoken";

function authenticate(optional) {
    return async (req, res, next) => {
        const reject = () => optional ? next() : res.status(401).json({ message: "Unauthorized" });
        const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1] || req.cookies?.token;
        if (!token) return reject();
        let decoded;
        try {
            decoded = jwt.verify(token, process.env.JWT_SECRET);
        } catch {
            return reject();
        }
        if (typeof decoded.id !== "string") return reject();
        const user = await User.findOne({ _id: decoded.id, accessToken: token });
        if (!user) return reject();
        req.user = user;
        req.authToken = token;
        next();
    };
}

export const optionalAuth = authenticate(true);
export default authenticate(false);
