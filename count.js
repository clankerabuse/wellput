const parseTweet = require('twitter-text/dist/parseTweet')
exports.count = text => parseTweet(text).weightedLength
