require('dotenv').config();
const express = require('express')
const app = express()
const port = process.env.PORT || 3000
const cors = require('cors');
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const stripe = require('stripe')(process.env.STRIPE_SECRET);
const { randomUUID } = require('crypto');


function generateTrackingId() {
  return randomUUID();
}




app.use(cors())
app.use(express.json())

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.cnb6fbt.mongodb.net/?appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});
async function run() {
    try {
        // Connect the client to the server	(optional starting in v4.7)
        await client.connect();
        const db = client.db('zap_shift_db')
        const parcelsCollections = db.collection('parcels')
        const paymentsCollections = db.collection('payments')
        const commentCollection = db.collection('comment')

        //parcels api

        app.get('/parcels', async (req, res) => {
            const query = {}
            const email = req.query.email
            if (email) {
                query.senderEmail = email
            }
            const options = { sort: { createdAt: -1 } }
            const cursor = parcelsCollections.find(query, options)
            const result = await cursor.toArray()
            res.send(result)
        })

        app.get('/parcels/:id', async (req, res) => {
            const id = req.params.id
            const query = { _id: new ObjectId(id) }
            const result = await parcelsCollections.findOne(query)
            res.send(result)
        })

        app.post('/parcels', async (req, res) => {
            const parcel = req.body
            parcel.parcelWeight = Number(parcel.parcelWeight)
            parcel.createdAt = new Date();
            const result = await parcelsCollections.insertOne(parcel)
            res.send(result)
        })

        app.delete('/parcels/:id', async (req, res) => {
            const id = req.params.id
            const query = {
                _id: new ObjectId(id)
            }
            const result = await parcelsCollections.deleteOne(query)

            res.send(result)
        })


        // Payment related api
        app.post('/payment-checkout-session', async (req, res) => {
            const paymentInfo = req.body
            console.log("This", paymentInfo)
            const amount = parseInt(paymentInfo.cost) * 100
            const session = await stripe.checkout.sessions.create({
                line_items: [
                    {
                        price_data: {
                            currency: "USD",
                            unit_amount: amount,
                            product_data: {
                                name: paymentInfo.parcelName
                            }
                        },
                        quantity: 1,

                    },
                ],
                mode: 'payment',
                customer_email: paymentInfo.senderEmail,
                metadata: {
                    parcelId: paymentInfo.parcelId,
                    parcelName: paymentInfo.parcelName
                },
                success_url: `${process.env.SITE_DOMAIN}/dashboard/payment-success?session_id={CHECKOUT_SESSION_ID}`,
                cancel_url: `${process.env.SITE_DOMAIN}/dashboard/payment-cancelled`,
            });
            res.send(session)
        })

        // payment check
        app.patch('/payment-success', async (req, res) => {
            const sessionId = req.query.session_id
            console.log(sessionId)
            const session = await stripe.checkout.sessions.retrieve(sessionId);
            console.log(session)

            const transactionId = session.payment_intent
            const query = {transactionId:transactionId}
            const paymentExist = await paymentsCollections.findOne(query)
            if(paymentExist){
                return res.send({message:'Already Exist', transactionId})
            }
            const trackingId = generateTrackingId()
            if (session.payment_status === 'paid') {
                const id = session.metadata.parcelId
                const query = { _id: new ObjectId(id) }
                const update = {
                    $set: {
                        paymentStatus: 'paid',
                        trackingId: trackingId,
                       
                    }
                }
                const options = {}
                const result = await parcelsCollections.updateOne(query, update, options)
                const payment = {
                    amount: session.amount_total / 100,
                    currency: session.currency,
                    customEmail: session.customer_email,
                    parcelId: session.metadata.parcelId,
                    parcelName: session.metadata.parcelName,
                    transactionId: session.payment_intent,
                    paymentStatus: session.payment_status,
                    paidAt: new Date(),
                    

                }
                if (payment.paymentStatus === 'paid') {
                    const resultPayment = await paymentsCollections.insertOne(payment)
                    res.send({ 
                        success: true, 
                        modifyParcel: result, 
                        trackingId:trackingId, 
                        transactionId : payment.transactionId,
                        paymentInfo: resultPayment })
                }

            }
        })

        app.get('/comment', async(req, res)=>{
            const productId = parseInt(req.query.productId)
            console.log(productId)
            const query = {productId:productId}
            const cursor = commentCollection.find(query)
            const result = await cursor.toArray()
            res.send(result)
        })

        // Send a ping to confirm a successful connection
        await client.db("admin").command({ ping: 1 });
        console.log("Pinged your deployment. You successfully connected to MongoDB!");
    } finally {
        // Ensures that the client will close when you finish/error
        // await client.close();
    }
}
run().catch(console.dir);

app.get('/', (req, res) => {
    res.send('Server running!')
})

app.listen(port, () => {
    console.log(`Example app listening on port ${port}`)
})