#!/usr/bin/env python3
"""
Makes packages/core/src/drumsNet.ts: the small network that hears bass drums and snares (core drums.ts).

It learns from 14,000 clips synthesised here (drums, basses, guitars, voices, rooms: all from random
numbers), so no recording, nor anybody's rights, is in it. To try a new one, grade it on real songs with
separate drum tracks before keeping it: the one shipped had 9 hits in 10 right on 144 of them (MUSDB18's
7 s excerpts, for research only: never train on them).

  python3 -m venv venv && venv/bin/pip install numpy scipy torch
  venv/bin/python scripts/drums-net.py        # about 4 minutes on an M-series Mac
"""
import base64
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from scipy.signal import butter, fftconvolve, sosfilt

R=8000
def lpn(r,n,lo,hi):
    s=butter(2,[lo,min(hi,3900)],'band',fs=R,output='sos'); return sosfilt(s,r.standard_normal(n))
def kick(r):
    n=int(R*r.uniform(.15,.6)); t=np.arange(n)/R; f0=r.uniform(38,75); f1=f0*r.uniform(1.3,7); k=r.uniform(.006,.05)
    ph=2*np.pi*(f0*t+(f1-f0)*k*(1-np.exp(-t/k))); d=r.uniform(.035,.22)
    y=np.sin(ph+r.uniform(0,1))*np.exp(-t/d)*np.minimum(1,t/r.uniform(.0005,.006))
    if r.random()<.35: y+=r.uniform(.1,.5)*np.sin(2*np.pi*r.uniform(75,130)*t)*np.exp(-t/r.uniform(.03,.09))
    y+=r.uniform(0,.5)*lpn(r,n,r.uniform(300,1500),r.uniform(1800,3800))*np.exp(-t/r.uniform(.003,.02))
    y=np.tanh(y*r.uniform(.5,3)); return y/np.abs(y).max()
def snare(r):
    n=int(R*r.uniform(.12,.5)); t=np.arange(n)/R; f=r.uniform(130,280)
    y=r.uniform(.2,1)*np.sin(2*np.pi*(f*t+f*.02*(1-np.exp(-t/.01))))*np.exp(-t/r.uniform(.02,.12))+r.uniform(.2,.7)*np.sin(2*np.pi*f*1.6*t)*np.exp(-t/.04)*r.random()
    y+=r.uniform(.2,1)*lpn(r,n,r.uniform(200,1200),3800)*np.exp(-t/r.uniform(.03,.2))
    if r.random()<.25: y+=r.uniform(.05,.35)*np.sin(2*np.pi*r.uniform(70,120)*t)*np.exp(-t/.06)
    y=np.tanh(y*r.uniform(.5,3)); return y/np.abs(y).max()
def tom(r):
    n=int(R*r.uniform(.2,.6)); t=np.arange(n)/R; f=r.uniform(85,220); y=np.sin(2*np.pi*(f*t+f*.4*.03*(1-np.exp(-t/.03))))*np.exp(-t/r.uniform(.07,.25))+.15*lpn(r,n,300,3000)*np.exp(-t/.01); return y/np.abs(y).max()
def hat(r):
    n=int(R*r.uniform(.03,.4)); t=np.arange(n)/R; y=lpn(r,n,r.uniform(1800,3000),3900)*np.exp(-t/r.uniform(.01,.15)); return y/(np.abs(y).max()+1e-9)
def tone(r,f,n,kind):
    t=np.arange(n)/R; y=np.zeros(n); sl=r.uniform(.6,2.2); vib=1+ (r.uniform(0,.015)*np.sin(2*np.pi*r.uniform(4,7)*t) if kind=='voice' else 0)
    ph=2*np.pi*np.cumsum(f*vib*np.ones(n))/R
    for h in range(1,int(min(24,3800/f))+1): y+=np.sin(h*ph+r.uniform(0,6))/h**sl*(r.uniform(.3,1.3))
    return y/(np.abs(y).max()+1e-9)
def add(o,y,at,g):
    i=int(at*R)
    if i<0 or i>=len(o): return
    m=min(len(y),len(o)-i); o[i:i+m]+=g*y[:m]
def clip(seed,sec=8):
    r=np.random.default_rng(seed); N=sec*R; o=np.zeros(N); S=[]; T=[]
    bpm=r.uniform(60,185); st=60/bpm/4; steps=int(r.choice([16,32])); sw=r.uniform(0,.25) if r.random()<.25 else 0
    K=[kick(r) for _ in range(r.integers(1,3))]; Sn=[snare(r) for _ in range(2)]; H=[hat(r) for _ in range(3)]; Tm=[tom(r) for _ in range(3)]
    mode=r.random(); w=np.where(np.arange(steps)%4==0,.65,np.where(np.arange(steps)%2==0,.3,.1))
    if mode<.12: kp=np.zeros(steps,bool)                       # no kick at all
    elif mode<.3: kp=np.arange(steps)%4==0
    elif mode<.38: kp=np.arange(steps)%2==0
    elif mode<.5: kp=np.arange(steps)==r.integers(0,3)*2
    else: kp=r.random(steps)<w*r.uniform(.3,1.1)
    sp=(np.arange(steps)%8==4)|(r.random(steps)<r.uniform(0,.15)); 
    if r.random()<.12: sp[:]=False
    if r.random()<.4: kp&=~sp
    hp=(np.arange(steps)%int(r.choice([1,2,4]))==0)&(r.random(steps)<.95)
    kg=r.uniform(.25,1); sg=r.uniform(.2,1); hg=r.uniform(0,.5); tg=r.uniform(.3,.9)
    off=r.uniform(0,st*4); jit=r.uniform(0,.01); fill=r.random()<.3
    n=int(sec/st)+1
    for i in range(n):
        t=off+i*st+(sw*st if i%2 else 0)+r.normal(0,jit); j=i%steps
        if fill and (i//16)%4==3 and j%16>=10 and r.random()<.6: add(o,Tm[r.integers(3)],t,tg*r.uniform(.6,1)); continue
        if kp[j] and r.random()<.95:
            g=kg*r.uniform(.6,1); add(o,K[0] if r.random()<.9 else K[-1],t,g); T.append(t)
            i0=int(t*R); 
        if sp[j]:
            q=r.uniform(.4,1); add(o,Sn[0 if r.random()<.8 else 1],t,sg*q); S.append(t)
        if hp[j]: add(o,H[r.integers(3)],t,hg*r.uniform(.4,1))
    if r.random()<.12: o[:]*=0; T=[]; S=[]                            # nothing but instruments
    # bass
    if r.random()<.9:
        root=r.uniform(36,75); sc=np.array([0,2,3,5,7,8,10,12]); bl=int(r.choice([1,2,2,4,4,8])); att=r.uniform(.001,.03); lock=r.random()<.35; pluck=r.random()<.5; bs=r.uniform(.15,1); fr=r.uniform(.3,1)
        i=0
        while i<n:
            L=bl*int(r.choice([1,1,1,2])); go=(kp[i%steps] or r.random()<.2) if lock else r.random()<fr
            if go:
                m=int(L*st*R*r.uniform(.7,1.02)); f=root*2**(sc[r.integers(8)]/12)
                y=tone(r,f,m,'bass'); t=np.arange(m)/R; e=np.minimum(1,t/att)*np.minimum(1,(m/R-t)/.01)
                if pluck: e*=np.exp(-t/r.uniform(.12,.8))
                if r.random()<.4: y[:80]+=r.uniform(0,.4)*r.standard_normal(min(80,m))[:80] if m>=80 else 0
                add(o,y*e,off+i*st+r.normal(0,jit),bs*r.uniform(.6,1))
            i+=L
    # chords, riffs
    for _ in range(r.integers(0,3)):
        g=r.uniform(.05,.5); L=int(r.choice([1,2,4,8,16])); base=r.uniform(80,330); dist=r.random()<.4; dec=r.uniform(.1,2)
        for i in range(0,n,L):
            if r.random()<.75:
                m=int(L*st*R); y=sum(tone(r,base*2**(q/12),m,'gtr') for q in r.choice([0,3,4,7,10,12],r.integers(1,4),replace=False)); t=np.arange(m)/R
                if dist: y=np.tanh(y*r.uniform(2,8))
                add(o,y/(np.abs(y).max()+1e-9)*np.exp(-t/dec)*np.minimum(1,t/r.uniform(.001,.03)),off+i*st,g*r.uniform(.5,1))
    if r.random()<.6:
        t=r.uniform(0,1)
        while t<sec:
            m=int(R*r.uniform(.1,.8)); f=r.uniform(90,450); y=tone(r,f,m,'voice'); e=np.sin(np.pi*np.arange(m)/m)**r.uniform(.2,1); add(o,(y+.1*r.standard_normal(m))*e,t,r.uniform(.1,.7)); t+=m/R+r.uniform(0,.5)
    o+=r.uniform(0,.03)*lpn(r,N,50,3500)
    if r.random()<.5:
        ir=r.standard_normal(int(R*r.uniform(.1,.6))); ir*=np.exp(-np.arange(len(ir))/R/r.uniform(.03,.2)); o+=r.uniform(.01,.12)*fftconvolve(o,ir)[:N]/np.sqrt((ir**2).sum())
    if r.random()<.5: # mastering tilt
        lo=sosfilt(butter(1,r.uniform(80,300),'low',fs=R,output='sos'),o); o=o+lo*r.uniform(-.6,1.2)
    o=np.tanh(o*r.uniform(.5,2.5)/(np.abs(o).max()+1e-9)*1.2)
    return o.astype('f4'),[[t for t in q if 0<=t<sec] for q in (T,S)]

HOP=80; WIN=512; F=WIN//2+1
# 28 bands: each bin up to 219 Hz, then wider and wider
edges=[1,2,3,4,5,6,7,8,9,10,11,12,13,14]+[int(round(14*(256/14)**(i/14))) for i in range(1,15)]
edges=sorted(set(edges)); NB=len(edges)-1
hann=np.hanning(WIN+1)[:WIN]
def spec(x):
    # frame i is centred on i*HOP
    x=np.concatenate([np.zeros(WIN//2),x,np.zeros(WIN//2)]); n=(len(x)-WIN)//HOP+1
    fr=np.lib.stride_tricks.sliding_window_view(x,WIN)[::HOP][:n]*hann
    p=np.abs(np.fft.rfft(fr,axis=1))**2
    b=np.stack([p[:,a:z].mean(1) for a,z in zip(edges[:-1],edges[1:])],1)
    ref=b.mean()+1e-9
    return np.log10(b/ref+1e-4).astype('f4')
class Net(nn.Module):
    def __init__(s,c=(24,24,16)):
        super().__init__(); L=[]; a=NB
        for w,d,k in zip(c,(1,2,4),(5,5,5)): L+=[nn.Conv1d(a,w,k,dilation=d,padding=d*(k//2)),nn.ReLU()]; a=w
        s.n=nn.Sequential(*L,nn.Conv1d(a,2,1))
    def forward(s,x): return s.n(x)

def one(s):
    x,t=clip(s); return spec(x),t

def train(X,Y,net,epochs,lr=3e-3,bs=64):
    X=torch.tensor(X).permute(0,2,1); Y=torch.tensor(Y).permute(0,2,1); o=torch.optim.AdamW(net.parameters(),lr,weight_decay=1e-3); n=len(X); sch=torch.optim.lr_scheduler.OneCycleLR(o,lr,total_steps=epochs*(n//bs+1))
    for e in range(epochs):
        net.train(); L=0
        for b in torch.randperm(n).split(bs):
            x=X[b].float().to(dev); y=Y[b].float().to(dev)
            x=x+torch.randn(len(b),NB,1,device=dev)*.15+torch.randn(len(b),1,1,device=dev)*.3
            l=nn.functional.binary_cross_entropy_with_logits(net(x),y,pos_weight=torch.tensor(2.,device=dev)); o.zero_grad(); l.backward(); o.step(); sch.step(); L+=l.item()*len(b)
    return L/n

if __name__ == '__main__':
    dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
    with ProcessPoolExecutor(8) as e: D=list(e.map(one,range(14000),chunksize=20))
    X=np.stack([d[0] for d in D]).astype('f2'); Y=np.zeros(X.shape[:2]+(2,),'f2')
    for i,d in enumerate(D):
        for q in (0,1):
            for t in d[1][q]:
                c=t*100
                for k in range(int(c)-2,int(c)+4):
                    if 0<=k<Y.shape[1]: Y[i,k,q]=max(Y[i,k,q],max(0,1-abs(k-c)/2.5))
    net = Net().to(dev)
    print('loss', train(X, Y, net, 16))
    sd = {k: v.cpu() for k, v in net.state_dict().items()}
    out=b''; sc=[]
    for k in [q for q in sd if q.endswith('weight')]:
        w=sd[k].numpy(); b=sd[k.replace('weight','bias')].numpy(); s=np.abs(w).max()/127; sc.append((float(s),float(np.abs(b).max()/127)))
        out+=np.round(w/s).astype('i1').tobytes()+np.round(b/sc[-1][1]).astype('i1').tobytes()
    (Path(__file__).parent.parent / 'packages/core/src/drumsNet.ts').write_text(f"""/** The network that hears drums (`drums.ts`), made by `scripts/drums-net.py` from sounds it synthesises: no recording went into it. Don't edit by hand. */
/** The bands heard: from this FFT bin to the next. */
export const EDGES = {edges}
/** Each layer's weights, then biases, are bytes times these. */
export const SCALES = {[[round(a, 8), round(b, 8)] for a, b in sc]}
export const WEIGHTS =
  '{base64.b64encode(out).decode()}'
""")
