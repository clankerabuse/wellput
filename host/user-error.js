// Only messages explicitly written for the UI may cross the native bridge.
module.exports=class UserError extends Error {
  constructor(message,details={}) { super(message); this.details=details }
}
