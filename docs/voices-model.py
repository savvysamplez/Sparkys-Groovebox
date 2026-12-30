# Makes src-tauri/models/voices.onnx from Google's YAMNet, keeping only the classes for voices, with 8-bit weights.
# It needs h5py, numpy and onnx, and yamnet.h5 (https://storage.googleapis.com/audioset/yamnet.h5) in the folder it runs in.
import h5py, numpy as np, onnx, sys
from onnx import helper as H, numpy_helper as N, TensorProto as T
f=h5py.File('yamnet.h5','r'); w={}
f.visititems(lambda n,o: w.__setitem__(n,np.array(o)) if isinstance(o,h5py.Dataset) else None)
def get(layer,kind):
    k=[n for n in w if ('/'+n).find('/'+layer+'/')>=0 and n.split('/')[-1].startswith(kind)]
    assert len(k)==1,(layer,kind,k,list(w)[:6]); return w[k[0]]
D=[(2,32),(1,64),(2,128),(1,128),(2,256),(1,256),(2,512),(1,512),(1,512),(1,512),(1,512),(1,512),(2,1024),(1,1024)]
nodes,inits=[],[]
def weight(name,x):
    # Eight bits each, with a scale for every channel, which is a quarter of the size.
    s=np.maximum(np.abs(x).reshape(x.shape[0],-1).max(1),1e-9)/127
    q=np.clip(np.round(x/s.reshape(-1,*[1]*(x.ndim-1))),-127,127).astype(np.int8)
    inits.extend([N.from_array(q,name+'_q'),N.from_array(s.astype(np.float32),name+'_s'),N.from_array(np.zeros(len(s),np.int8),name+'_z')])
    nodes.append(H.make_node('DequantizeLinear',[name+'_q',name+'_s',name+'_z'],[name],axis=0))
def conv(x,name,layer,kernel,stride,group):
    m,v,b=(get(layer+'/bn',k) for k in('moving_mean','moving_variance','beta'))
    g=1/np.sqrt(v+1e-4); k=kernel*g.reshape(-1,1,1,1); bias=(b-m*g).astype(np.float32)
    weight(name+'_w',k.astype(np.float32)); inits.append(N.from_array(bias,name+'_b'))
    nodes.append(H.make_node('Conv',[x,name+'_w',name+'_b'],[name+'_c'],kernel_shape=list(k.shape[2:]),strides=[stride]*2,group=group,auto_pad='SAME_UPPER'))
    nodes.append(H.make_node('Relu',[name+'_c'],[name+'_o'])); return name+'_o'
x='patches'
for i,(st,ch) in enumerate(D,1):
    if i==1: x=conv(x,'l1','layer1/conv',get('layer1/conv','kernel').transpose(3,2,0,1),st,1)
    else:
        d=get(f'layer{i}/depthwise_conv','depthwise_kernel').transpose(2,3,0,1)
        x=conv(x,f'l{i}d',f'layer{i}/depthwise_conv',d,st,d.shape[0])
        x=conv(x,f'l{i}p',f'layer{i}/pointwise_conv',get(f'layer{i}/pointwise_conv','kernel').transpose(3,2,0,1),1,1)
KEEP=[0,24,25,27,29,31,249]  # speech, singing, choir, chant, child singing, rapping, vocal music
dk=[n for n in w if n.split('/')[-1].startswith('kernel') and w[n].shape==(1024,521)][0]; db=[n for n in w if n.split('/')[-1].startswith('bias') and w[n].shape==(521,)][0]
nodes.append(H.make_node('GlobalAveragePool',[x],['pool'])); nodes.append(H.make_node('Flatten',['pool'],['flat'],axis=1))
inits+= [N.from_array(w[dk][:,KEEP].astype(np.float32),'dense_w'),N.from_array(w[db][KEEP].astype(np.float32),'dense_b')]
nodes.append(H.make_node('Gemm',['flat','dense_w','dense_b'],['logits'])); nodes.append(H.make_node('Sigmoid',['logits'],['voices']))
g=H.make_graph(nodes,'voices',[H.make_tensor_value_info('patches',T.FLOAT,['n',1,96,64])],[H.make_tensor_value_info('voices',T.FLOAT,['n',len(KEEP)])],inits)
m=H.make_model(g,opset_imports=[H.make_opsetid('',13)],producer_name='yamnet, only its voices'); m.ir_version=8
onnx.checker.check_model(m); onnx.save(m,'voices.onnx'); print(len(m.SerializeToString()))
